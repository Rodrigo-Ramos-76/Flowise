import { ChatOpenAI, OpenAIChatInput } from '@langchain/openai'
import { BaseCache } from '@langchain/core/caches'
import { BaseChatModelParams } from '@langchain/core/language_models/chat_models'
import { ICommonObject, INode, INodeData, INodeParams } from '../../../src/Interface'
import { getBaseClasses, getCredentialData, getCredentialParam } from '../../../src/utils'

/**
 * Chat model node for the Muse model family.
 * Muse is served through an OpenAI-compatible Chat Completions endpoint
 * (Meta Model API: https://api.meta.ai/v1), so it reuses LangChain's ChatOpenAI client
 * with a custom base URL. Other OpenAI-compatible hosts (OpenRouter, AIMLAPI, NVIDIA NIM)
 * work by changing "Base Path" and the model name.
 */
class ChatMuse_ChatModels implements INode {
    label: string
    name: string
    version: number
    type: string
    icon: string
    category: string
    description: string
    baseClasses: string[]
    credential: INodeParams
    inputs: INodeParams[]

    constructor() {
        this.label = 'ChatMuse'
        this.name = 'chatMuse'
        this.version = 1.0
        this.type = 'ChatMuse'
        this.icon = 'muse.svg'
        this.category = 'Chat Models'
        this.description = 'Wrapper around Muse chat models through an OpenAI-compatible endpoint'
        this.baseClasses = [this.type, ...getBaseClasses(ChatOpenAI)]
        this.credential = {
            label: 'Connect Credential',
            name: 'credential',
            type: 'credential',
            credentialNames: ['museApi']
        }
        this.inputs = [
            {
                label: 'Cache',
                name: 'cache',
                type: 'BaseCache',
                optional: true
            },
            {
                label: 'Model Name',
                name: 'modelName',
                type: 'options',
                options: [
                    { label: 'muse-spark-1.3', name: 'muse-spark-1.3' },
                    { label: 'muse-spark-1.2', name: 'muse-spark-1.2' },
                    { label: 'muse-spark-1.1', name: 'muse-spark-1.1' },
                    { label: 'muse-wonder', name: 'muse-wonder' },
                    { label: 'muse-glimmer-30b', name: 'muse-glimmer-30b' }
                ],
                default: 'muse-spark-1.1'
            },
            {
                label: 'Custom Model Name',
                name: 'customModelName',
                type: 'string',
                placeholder: 'meta/muse-wonder',
                description: 'Overrides Model Name. Use it for provider-specific IDs (e.g. OpenRouter "meta/muse-wonder")',
                optional: true,
                additionalParams: true
            },
            {
                label: 'Temperature',
                name: 'temperature',
                type: 'number',
                step: 0.1,
                default: 0.7,
                optional: true
            },
            {
                label: 'Streaming',
                name: 'streaming',
                type: 'boolean',
                default: true,
                optional: true,
                additionalParams: true
            },
            {
                label: 'Max Tokens',
                name: 'maxTokens',
                type: 'number',
                step: 1,
                optional: true,
                additionalParams: true
            },
            {
                label: 'Top Probability',
                name: 'topP',
                type: 'number',
                step: 0.1,
                optional: true,
                additionalParams: true
            },
            {
                label: 'Timeout',
                name: 'timeout',
                type: 'number',
                step: 1,
                optional: true,
                additionalParams: true
            },
            {
                label: 'Base Path',
                name: 'basePath',
                type: 'string',
                default: 'https://api.meta.ai/v1',
                description: 'OpenAI-compatible endpoint that serves Muse',
                optional: true,
                additionalParams: true
            },
            {
                label: 'Base Options',
                name: 'baseOptions',
                type: 'json',
                description: 'Extra HTTP headers sent with every request, e.g. {"HTTP-Referer": "..."}',
                optional: true,
                additionalParams: true
            }
        ]
    }

    async init(nodeData: INodeData, _: string, options: ICommonObject): Promise<any> {
        const temperature = nodeData.inputs?.temperature as string
        const modelName = nodeData.inputs?.modelName as string
        const customModelName = nodeData.inputs?.customModelName as string
        const maxTokens = nodeData.inputs?.maxTokens as string
        const topP = nodeData.inputs?.topP as string
        const timeout = nodeData.inputs?.timeout as string
        const streaming = nodeData.inputs?.streaming as boolean
        const basePath = (nodeData.inputs?.basePath as string) || 'https://api.meta.ai/v1'
        const baseOptions = nodeData.inputs?.baseOptions
        const cache = nodeData.inputs?.cache as BaseCache

        const credentialData = await getCredentialData(nodeData.credential ?? '', options)
        const museApiKey = getCredentialParam('museApiKey', credentialData, nodeData)

        const obj: Partial<OpenAIChatInput> & BaseChatModelParams & { openAIApiKey?: string } = {
            modelName: customModelName || modelName,
            openAIApiKey: museApiKey,
            streaming: streaming ?? true
        }

        if (temperature) obj.temperature = parseFloat(temperature)
        if (maxTokens) obj.maxTokens = parseInt(maxTokens, 10)
        if (topP) obj.topP = parseFloat(topP)
        if (timeout) obj.timeout = parseInt(timeout, 10)
        if (cache) obj.cache = cache

        let parsedBaseOptions: any = undefined
        if (baseOptions) {
            try {
                parsedBaseOptions = typeof baseOptions === 'object' ? baseOptions : JSON.parse(baseOptions)
            } catch (exception) {
                throw new Error("Invalid JSON in the ChatMuse's Base Options: " + exception)
            }
        }

        const model = new ChatOpenAI(obj, {
            baseURL: basePath,
            defaultHeaders: parsedBaseOptions
        })

        return model
    }
}

module.exports = { nodeClass: ChatMuse_ChatModels }
