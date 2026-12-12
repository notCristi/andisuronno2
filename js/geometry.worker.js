// Builds the bottle's heavy geometry off the main thread (see shape.js)
import { buildHeavy, transferables } from './shape.js';

const data = buildHeavy();
postMessage(data, transferables(data));
