import { INodeParams, INodeCredential } from '../src/Interface'

class FirebaseServiceAccount implements INodeCredential {
    label: string
    name: string
    version: number
    description: string
    inputs: INodeParams[]

    constructor() {
        this.label = 'Firebase Service Account'
        this.name = 'firebaseServiceAccount'
        this.version = 1.0
        this.description =
            'Generate a private key in Firebase Console > Project settings > Service accounts. Refer to <a target="_blank" href="https://firebase.google.com/docs/admin/setup#initialize_the_sdk_in_non-google_environments">official guide</a>'
        this.inputs = [
            {
                label: 'Project ID',
                name: 'projectId',
                type: 'string',
                placeholder: 'my-project-id'
            },
            {
                label: 'Client Email',
                name: 'clientEmail',
                type: 'string',
                placeholder: 'firebase-adminsdk-xxxxx@my-project-id.iam.gserviceaccount.com'
            },
            {
                label: 'Private Key',
                name: 'privateKey',
                type: 'password',
                description: 'The "private_key" value from the service account JSON, including the BEGIN/END lines'
            }
        ]
    }
}

module.exports = { credClass: FirebaseServiceAccount }
