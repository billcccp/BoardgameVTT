/**
 * Updates the current user may not be allowed to make (e.g. a Monster roll applying Injuries to
 * another player's Hero, or changing world-level solo caches) are relayed to the active GM.
 */
const CHANNEL = "system.euthia";
const handlers = {};

async function doUpdates(updates, message) {
  for (const { uuid, data } of updates) {
    const doc = await fromUuid(uuid);
    if (doc) await doc.update(data);
  }
  if (message) await game.messages.get(message.id)?.update(message.data);
}

function canDo(updates, message) {
  for (const { uuid } of updates) {
    const doc = fromUuidSync(uuid);
    if (doc && !doc.isOwner) return false;
  }
  if (message) {
    const msg = game.messages.get(message.id);
    if (msg && !msg.isOwner) return false;
  }
  return true;
}

function noGM() {
  ui.notifications.warn("A GM must be connected to apply this change.");
}

/**
 * @param {{uuid:string, data:object}[]} updates
 * @param {{id:string, data:object}} [message]
 */
export async function gmUpdate(updates = [], message = null) {
  if (game.user.isGM || canDo(updates, message)) return doUpdates(updates, message);
  if (!game.users.activeGM) return noGM();
  game.socket.emit(CHANNEL, { action: "update", updates, message });
}

/** Register a function the GM runs on behalf of players. */
export function registerGMHandler(name, fn) {
  handlers[name] = fn;
}

/** Run a registered handler as GM (locally when the user is the GM). */
export async function callGM(name, ...args) {
  if (game.user.isGM) return handlers[name]?.(...args);
  if (!game.users.activeGM) return noGM();
  game.socket.emit(CHANNEL, { action: "call", name, args });
}

export function registerSocket() {
  game.socket.on(CHANNEL, async payload => {
    if (!game.user.isActiveGM) return;
    if (payload?.action === "update") await doUpdates(payload.updates ?? [], payload.message);
    if (payload?.action === "call") await handlers[payload.name]?.(...(payload.args ?? []));
  });
}
