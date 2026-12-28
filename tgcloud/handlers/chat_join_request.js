import { noteJoinRequest } from '../lib/channels.js';

export default (request) => noteJoinRequest(request.chat.id, request.from.id);
