export let lastServer = null;
const http = {
  createServer(handler) { lastServer = { handler, on() {}, listen() {} }; return lastServer; },
};
export default http;
