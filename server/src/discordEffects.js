import { ChannelType, PermissionsBitField } from "discord.js";
import { check } from "./treasury.js";

const overwrite = (ch, id) => ch.permissionOverwrites.cache.get(id);

export function discordEffects({ client, store, guild, state, channels, env }) {
  const { portal } = store;
  const room = (id) => {
    const ch = guild()?.channels.cache.get(id);
    check(ch?.type === ChannelType.GuildVoice, "전용 음성채널을 확인하세요.");
    return ch;
  };
  const setEffect = (id, fields) => portal.update((s) => Object.assign(portal.lookup(s, "effects", id), fields));
  async function apply(x) {
    const g = guild(),
      key = x.key,
      target = x.target,
      reason = "T&B 이벤트 " + x.id;
    const m = await g.members.fetch({ user: target, force: true });
    const source = state(target);
    const before = { source };
    const save = () => {
      check(!portal.get("effects", x.id).end);
      setEffect(x.id, { before });
    };
    if (["kick", "move", "cell", "exile", "mute", "disband"].includes(key)) {
      if (x.event && (source !== x.source || state(x.actor) !== source || m.voice.serverMute)) {
        setEffect(x.id, { end: Date.now(), restored: true });
        return;
      }
      check(channels.includes(source) && source === state(x.actor), "같은 이벤트 채널에서만 가능합니다.");
      if (key === "mute") {
        check(
          m.voice.serverMute === false &&
            x.until &&
            room(source).permissionsFor(g.members.me).has("MuteMembers"),
        );
        before.serverMute = false;
        save();
        try {
          await m.voice.setMute(true, reason);
        } catch (err) {
          if (err.status >= 400 && err.status < 500) setEffect(x.id, { before: null });
          throw err;
        }
      } else if (["kick", "disband"].includes(key)) {
        save();
        await m.voice.disconnect(reason);
      } else {
        before.dest =
          key === "move" ? x.value : key === "cell" ? env.TNB_CELL_CHANNEL : env.TNB_EXILE_CHANNEL;
        check(before.dest !== source && (key !== "move" || channels.includes(before.dest)));
        const dest = room(before.dest);
        save();
        await m.voice.setChannel(dest, reason);
      }
    } else if (key === "nick") {
      before.nick = m.nickname;
      save();
      await m.setNickname(x.value, reason);
    } else if (["demote", "vip"].includes(key)) {
      const role = g.roles.cache.get(key === "vip" ? env.TNB_VIP_ROLE : env.TNB_DEMOTE_ROLE);
      check(
        role &&
          role.editable &&
          !role.managed &&
          role.permissions.bitfield === 0n &&
          !m.roles.cache.has(role.id),
      );
      for (const ch of g.channels.cache.values()) {
        const rule = ch.permissionOverwrites?.cache.get(role.id);
        if (rule)
          check(
            (rule.allow.bitfield & ~PermissionsBitField.resolve(["Connect", "ViewChannel", "Speak"])) ===
              0n && rule.deny.bitfield === 0n,
          );
      }
      before.role = role.id;
      save();
      await m.roles.add(role, reason);
    } else if (["color", "title"].includes(key)) {
      save();
      const role = await g.roles.create({
        name: key === "color" ? "T&B · 개인 색상" : "T&B · " + x.value,
        permissions: [],
        color: key === "color" ? x.value : undefined,
        reason,
      });
      before.resource = role.id;
      setEffect(x.id, { before });
      await m.roles.add(role, reason);
    } else if (key === "rename") {
      check(channels.includes(source));
      const ch = room(source);
      before.name = ch.name;
      save();
      await ch.setName(x.value, reason);
    } else if (key === "office") {
      check(g.channels.cache.get(env.TNB_OFFICE_CATEGORY)?.type === ChannelType.GuildCategory);
      save();
      const ch = await g.channels.create({
        name: "집무실 · " + m.displayName,
        type: ChannelType.GuildVoice,
        parent: env.TNB_OFFICE_CATEGORY,
        reason,
        permissionOverwrites: [
          { id: g.id, deny: ["Connect", "ViewChannel"] },
          { id: target, allow: ["Connect", "ViewChannel"] },
          { id: client.user.id, allow: ["ViewChannel", "ManageChannels"] },
        ],
      });
      before.resource = ch.id;
      setEffect(x.id, { before });
    } else if (key === "limit" || key === "door") {
      const office = portal.load().effects.find((y) => y.key === "office" && !y.end && y.target === target);
      const ch = room(office?.before?.resource);
      check(ch.parentId === env.TNB_OFFICE_CATEGORY);
      save();
      if (key === "limit") await ch.setUserLimit(Number(x.value), reason);
      else {
        const guest = await g.members.fetch(x.guest);
        if (overwrite(ch, x.guest)) await ch.permissionOverwrites.delete(guest, reason);
        else await ch.permissionOverwrites.edit(guest, { ViewChannel: true, Connect: true }, { reason });
      }
    } else check(false);
    setEffect(x.id, { applied: true, ...(!x.until ? { end: Date.now(), restored: true } : {}) });
  }
  async function restore(x) {
    const b = x.before,
      g = guild(),
      target = x.target;
    if (!b) return;
    const reason = "T&B 원상복구 " + x.id;
    if (x.key === "mute" && b.serverMute === false) {
      const voice = g.voiceStates.cache.get(target);
      if (!voice?.channelId) return false;
      if (voice.serverMute) await voice.setMute(false, reason);
    } else if (x.key === "mute") {
      // Restore channel overrides left by deployments predating server mute.
      const ch = g.channels.cache.get(b.source),
        rule = ch && overwrite(ch, target);
      if (rule?.deny.has("Speak")) {
        if (
          !b.existed &&
          rule.allow.bitfield === 0n &&
          rule.deny.bitfield === PermissionsBitField.Flags.Speak
        )
          await rule.delete(reason);
        else await rule.edit({ Speak: b.speak }, reason);
      }
    } else if (["cell", "exile"].includes(x.key) && state(target) === b.dest) {
      await g.voiceStates.cache.get(target).setChannel(room(b.source), reason);
    } else if (x.key === "rename") {
      const ch = g.channels.cache.get(b.source);
      if (ch?.name === x.value) await ch.setName(b.name, reason);
    } else if (x.key === "office" && b.resource) {
      const ch = g.channels.cache.get(b.resource);
      if (ch && ch.parentId === env.TNB_OFFICE_CATEGORY) await ch.delete(reason);
    } else if (["title", "color"].includes(x.key) && b.resource) {
      const r = g.roles.cache.get(b.resource);
      if (r && r.permissions.bitfield === 0n && r.name.startsWith("T&B · ")) await r.delete(reason);
    } else if (b.role || x.key === "nick") {
      const m = await g.members.fetch({ user: target, force: true }).catch((e) => {
        if (e.code !== 10007) throw e;
      });
      if (m && b.role && m.roles.cache.has(b.role)) await m.roles.remove(b.role, reason);
      if (m && x.key === "nick" && m.nickname === x.value) await m.setNickname(b.nick, reason);
    }
  }

  return async function processEffects(effects) {
    for (const x of effects.filter((x) => x.remote && !x.restored)) {
      try {
        if (
          x.key === "mute" &&
          x.applied &&
          !x.end &&
          (state(x.target) !== x.before.source || (x.event && state(x.actor) !== x.before.source))
        )
          setEffect(x.id, { end: Date.now() });
        const live = portal.get("effects", x.id);
        if (live.restored) continue;
        if (live.end) {
          if (!live.applied && !live.before && !live.event && !store.disabled)
            portal.update((s, t) => portal.fail(s, x.entry, t));
          if ((await restore(live)) === false) continue;
          setEffect(x.id, { restored: true });
        } else if (!live.applied && !store.disabled) {
          if (live.before) throw Error("Interrupted effect");
          await apply(live);
        }
      } catch (e) {
        if (!portal.get("effects", x.id).applied) portal.update((s, t) => portal.fail(s, x.entry, t));
        console.error("T&B 효과 처리", x.key, e.code || e.name);
      }
    }
  };
}
