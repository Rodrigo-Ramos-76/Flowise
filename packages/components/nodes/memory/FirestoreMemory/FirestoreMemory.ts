import { createHash } from 'crypto'
import { App, cert, getApps, initializeApp } from 'firebase-admin/app'
import { CollectionReference, Firestore, getFirestore } from 'firebase-admin/firestore'
import { BufferMemory, BufferMemoryInput } from 'langchain/memory'
import { BaseListChatMessageHistory } from '@langchain/core/chat_history'
import { mapStoredMessageToChatMessage, AIMessage, HumanMessage, BaseMessage, StoredMessage } from '@langchain/core/messages'
import { convertBaseMessagetoIMessage, getBaseClasses, getCredentialData, getCredentialParam } from '../../../src/utils'
import { FlowiseMemory, ICommonObject, IMessage, INode, INodeData, INodeParams, MemoryMethods, MessageType } from '../../../src/Interface'

/**
 * Data model
 *   {collectionName}/{sessionId}                      -> { sessionId, updatedAt }
 *   {collectionName}/{sessionId}/messages/{messageId} -> { type, data, createdAt }
 *
 * Each message is its own document, so long conversations never hit the 1 MiB document limit.
 */
const MESSAGES_SUBCOLLECTION = 'messages'

let lastTimestamp = 0
// Strictly increasing timestamp within this process, so messages written in the same millisecond keep their order
const nextTimestamp = (): number => {
    lastTimestamp = Math.max(Date.now(), lastTimestamp + 1)
    return lastTimestamp
}

const getFirestoreClient = (projectId: string, clientEmail: string, privateKey: string): Firestore => {
    // Keys pasted from the JSON file often keep "\n" as literal characters
    const normalizedKey = privateKey.replace(/\\n/g, '\n')
    // One Firebase app per distinct credential, reused across flows and requests
    const appName = 'flowise-' + createHash('sha256').update(`${projectId}|${clientEmail}|${normalizedKey}`).digest('hex').slice(0, 16)

    let app: App | undefined = getApps().find((a) => a.name === appName)
    if (!app) {
        app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey: normalizedKey }), projectId }, appName)
    }
    return getFirestore(app)
}

const messagesRef = (collection: CollectionReference, sessionId: string): CollectionReference =>
    collection.doc(sessionId).collection(MESSAGES_SUBCOLLECTION)

const readMessages = async (collection: CollectionReference, sessionId: string): Promise<BaseMessage[]> => {
    const snapshot = await messagesRef(collection, sessionId).orderBy('createdAt', 'asc').get()
    const stored = snapshot.docs.map((doc) => {
        const { type, data } = doc.data()
        return { type, data } as StoredMessage
    })
    return stored.map(mapStoredMessageToChatMessage)
}

const writeMessages = async (firestore: Firestore, collection: CollectionReference, sessionId: string, messages: BaseMessage[]) => {
    if (!messages.length) return
    const batch = firestore.batch()
    const updatedAt = nextTimestamp()
    batch.set(collection.doc(sessionId), { sessionId, updatedAt }, { merge: true })
    for (const message of messages) {
        // JSON round-trip drops undefined fields, which Firestore rejects
        const stored = JSON.parse(JSON.stringify(message.toDict())) as StoredMessage
        batch.set(messagesRef(collection, sessionId).doc(), { type: stored.type, data: stored.data, createdAt: nextTimestamp() })
    }
    await batch.commit()
}

const deleteSession = async (firestore: Firestore, collection: CollectionReference, sessionId: string) => {
    // Removes the session document and its messages subcollection
    await firestore.recursiveDelete(collection.doc(sessionId))
}

class Firestore_Memory implements INode {
    label: string
    name: string
    version: number
    description: string
    type: string
    icon: string
    category: string
    baseClasses: string[]
    credential: INodeParams
    inputs: INodeParams[]

    constructor() {
        this.label = 'Firestore Chat Memory'
        this.name = 'firestoreChatMemory'
        this.version = 1.0
        this.type = 'FirestoreChatMemory'
        this.icon = 'firestore.svg'
        this.category = 'Memory'
        this.description = 'Stores the conversation in Google Cloud Firestore (Firebase)'
        this.baseClasses = [this.type, ...getBaseClasses(BufferMemory)]
        this.credential = {
            label: 'Connect Credential',
            name: 'credential',
            type: 'credential',
            credentialNames: ['firebaseServiceAccount']
        }
        this.inputs = [
            {
                label: 'Collection Name',
                name: 'collectionName',
                type: 'string',
                default: 'flowise_chat_sessions',
                description: 'Firestore collection where each session is stored as a document'
            },
            {
                label: 'Session Id',
                name: 'sessionId',
                type: 'string',
                description:
                    'If not specified, a random id will be used. Learn <a target="_blank" href="https://docs.flowiseai.com/memory/long-term-memory#ui-and-embedded-chat">more</a>',
                default: '',
                additionalParams: true,
                optional: true
            },
            {
                label: 'Memory Key',
                name: 'memoryKey',
                type: 'string',
                default: 'chat_history',
                additionalParams: true
            }
        ]
    }

    async init(nodeData: INodeData, _: string, options: ICommonObject): Promise<any> {
        return initializeFirestoreMemory(nodeData, options)
    }
}

const initializeFirestoreMemory = async (nodeData: INodeData, options: ICommonObject): Promise<BufferMemory> => {
    const collectionName = (nodeData.inputs?.collectionName as string) || 'flowise_chat_sessions'
    const memoryKey = (nodeData.inputs?.memoryKey as string) || 'chat_history'
    const sessionId = nodeData.inputs?.sessionId as string

    const credentialData = await getCredentialData(nodeData.credential ?? '', options)
    const projectId = getCredentialParam('projectId', credentialData, nodeData)
    const clientEmail = getCredentialParam('clientEmail', credentialData, nodeData)
    const privateKey = getCredentialParam('privateKey', credentialData, nodeData)
    if (!projectId || !clientEmail || !privateKey) {
        throw new Error('Firestore Chat Memory: Project ID, Client Email and Private Key are required')
    }

    const firestore = getFirestoreClient(projectId, clientEmail, privateKey)
    const collection = firestore.collection(collectionName)

    const chatHistory = new FirestoreChatMessageHistory({ firestore, collection, sessionId })

    return new BufferMemoryExtended({
        memoryKey,
        chatHistory,
        sessionId,
        firestore,
        collection
    })
}

interface FirestoreFields {
    firestore: Firestore
    collection: CollectionReference
    sessionId: string
}

class FirestoreChatMessageHistory extends BaseListChatMessageHistory {
    lc_namespace = ['langchain', 'stores', 'message', 'firestore']
    sessionId: string
    firestore: Firestore
    collection: CollectionReference

    constructor(fields: FirestoreFields) {
        super(fields)
        this.sessionId = fields.sessionId
        this.firestore = fields.firestore
        this.collection = fields.collection
    }

    async getMessages(): Promise<BaseMessage[]> {
        if (!this.sessionId) return []
        return readMessages(this.collection, this.sessionId)
    }

    async addMessage(message: BaseMessage): Promise<void> {
        if (!this.sessionId) return
        await writeMessages(this.firestore, this.collection, this.sessionId, [message])
    }

    async clear(): Promise<void> {
        if (!this.sessionId) return
        await deleteSession(this.firestore, this.collection, this.sessionId)
    }
}

class BufferMemoryExtended extends FlowiseMemory implements MemoryMethods {
    sessionId = ''
    firestore: Firestore
    collection: CollectionReference

    constructor(fields: BufferMemoryInput & FirestoreFields) {
        super(fields)
        this.sessionId = fields.sessionId
        this.firestore = fields.firestore
        this.collection = fields.collection
    }

    async getChatMessages(overrideSessionId = '', returnBaseMessages = false): Promise<IMessage[] | BaseMessage[]> {
        const id = overrideSessionId ? overrideSessionId : this.sessionId
        if (!id) return []
        const baseMessages = await readMessages(this.collection, id)
        return returnBaseMessages ? baseMessages : convertBaseMessagetoIMessage(baseMessages)
    }

    async addChatMessages(msgArray: { text: string; type: MessageType }[], overrideSessionId = ''): Promise<void> {
        const id = overrideSessionId ? overrideSessionId : this.sessionId
        if (!id) return
        const input = msgArray.find((msg) => msg.type === 'userMessage')
        const output = msgArray.find((msg) => msg.type === 'apiMessage')

        const messages: BaseMessage[] = []
        if (input) messages.push(new HumanMessage(input.text))
        if (output) messages.push(new AIMessage(output.text))
        await writeMessages(this.firestore, this.collection, id, messages)
    }

    async clearChatMessages(overrideSessionId = ''): Promise<void> {
        const id = overrideSessionId ? overrideSessionId : this.sessionId
        if (!id) return
        await deleteSession(this.firestore, this.collection, id)
        await this.clear()
    }
}

module.exports = { nodeClass: Firestore_Memory }
