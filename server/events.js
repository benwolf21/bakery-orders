const clients = new Set();
let counter = 0;

export function addClient(res, employee) {
  const client = { res, employee };
  clients.add(client);
  res.on('close', () => clients.delete(client));
  return client;
}

function visible(client, event) {
  const who = client.employee;
  if (who.role === 'department') return !event.departments || event.departments.includes(who.department_id);
  return true;
}

export function broadcast(events) {
  for (const event of events) {
    counter += 1;
    const payload = JSON.stringify({ ...event, seq: counter });
    for (const client of clients) {
      if (visible(client, event)) client.res.write(`id: ${counter}\nevent: change\ndata: ${payload}\n\n`);
    }
  }
}

export function heartbeat() {
  for (const client of clients) client.res.write(': keep-alive\n\n');
}

export const clientCount = () => clients.size;
