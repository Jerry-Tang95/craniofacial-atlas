import {makeTexture} from './texture.mjs'

const tile=makeTexture()
self.postMessage(tile,[tile.buffer])
