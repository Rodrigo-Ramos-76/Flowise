import { INodeParams, INodeCredential } from '../src/Interface'

class MuseApi implements INodeCredential {
    label: string
    name: string
    version: number
    description: string
    inputs: INodeParams[]

    constructor() {
        this.label = 'Muse API'
        this.name = 'museApi'
        this.version = 1.0
        this.description = 'API key for the Muse models (Meta Model API or any OpenAI-compatible provider that serves Muse)'
        this.inputs = [
            {
                label: 'Muse Api Key',
                name: 'museApiKey',
                type: 'password'
            }
        ]
    }
}

module.exports = { credClass: MuseApi }
