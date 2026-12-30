import { ChannelType } from "discord.js";

const notices = [
  "address",
  "impeach",
  "meeting",
  "bill",
  "early",
  "veto",
  "retrial",
  "forgive",
  "pardon",
  "martial",
  "hearing",
  "solo",
  "speech",
  "filibuster",
];
const voice = ["mute", "solo", "speech", "filibuster", "martial", "hearing"];
const move = ["move", "kick", "cell", "exile", "disband"];
const roles = ["demote", "vip", "color", "title", "office", "door"];
export function shopBlock(key, guild, env, channels, source) {
  const me = guild?.members.me;
  if (!me) return "봇 권한 확인 중입니다.";
  const channel = (id) => guild?.channels.cache.get(id);
  const can = (ch, permission) => ch?.permissionsFor(me)?.has(permission);
  if (key === "nick" && !me?.permissions.has("ManageNicknames")) return "봇의 별명 관리 권한이 필요합니다.";
  if (roles.includes(key) && !me?.permissions.has("ManageRoles")) return "봇의 역할 관리 권한이 필요합니다.";
  if (["vip", "demote"].includes(key)) {
    const role = guild.roles.cache.get(key === "vip" ? env.TNB_VIP_ROLE : env.TNB_DEMOTE_ROLE);
    if (!role?.editable || role.managed || role.permissions.bitfield !== 0n)
      return "상점 전용 역할과 봇의 역할 순서를 확인하세요.";
    if (
      key === "vip" &&
      env.TNB_SETUP_SHOP === "1" &&
      channel(env.TNB_VIP_CHANNEL)?.type !== ChannelType.GuildVoice
    )
      return "VIP 라운지 개설 대기 중입니다.";
  }
  if (["office", "door", "limit"].includes(key)) {
    const category = channel(env.TNB_OFFICE_CATEGORY);
    if (category?.type !== ChannelType.GuildCategory || !can(category, "ManageChannels"))
      return "집무실 카테고리와 채널 관리 권한이 필요합니다.";
  }
  if (voice.includes(key) || move.includes(key) || key === "rename") {
    const permission =
      key === "rename" ? "ManageChannels" : voice.includes(key) ? "MuteMembers" : "MoveMembers";
    const label = { ManageChannels: "채널 관리", MuteMembers: "멤버 음소거", MoveMembers: "멤버 이동" }[
      permission
    ];
    const rooms = channels.map(channel).filter((c) => c?.type === ChannelType.GuildVoice);
    if (!rooms.length) return "사용 가능한 음성방이 없습니다.";
    if (!rooms.some((c) => (!source || source === c.id) && can(c, ["ViewChannel", permission])))
      return "대상 음성방에 봇의 " + label + " 권한이 필요합니다.";
    if (key === "move" && rooms.filter((c) => can(c, ["ViewChannel", "Connect"])).length < 2)
      return "봇이 연결할 수 있는 음성방이 두 곳 이상 필요합니다.";
    if (["cell", "exile"].includes(key)) {
      const dest = channel(key === "cell" ? env.TNB_CELL_CHANNEL : env.TNB_EXILE_CHANNEL);
      if (dest?.type !== ChannelType.GuildVoice || !can(dest, ["ViewChannel", "Connect"]))
        return "전용 이동 채널 설정이 필요합니다.";
    }
  }
  if (notices.includes(key)) {
    const ch = channel(env.TNB_NOTICE_CHANNEL);
    if (!ch?.isTextBased() || !can(ch, ["ViewChannel", "SendMessages"]))
      return "봇이 공고를 보낼 수 있는 채널이 필요합니다.";
  }
  return null;
}

// Provision only missing, explicitly enabled resources. A deleted resource is not recreated.
export async function prepareShop(guild, db, env) {
  if (env.TNB_SETUP_SHOP !== "1" || !guild?.members.me) return;
  db.exec(
    "CREATE TABLE IF NOT EXISTS discord_shop(guild TEXT, name TEXT, resource TEXT, PRIMARY KEY(guild,name))",
  );
  const rows = db.prepare("SELECT name,resource FROM discord_shop WHERE guild=?").all(guild.id);
  for (const row of rows) env[row.name] ||= row.resource;
  const save = (key, id) => {
    db.prepare("INSERT INTO discord_shop VALUES(?,?,?)").run(guild.id, key, id);
    env[key] = id;
  };
  const me = guild.members.me,
    reason = "T&B 권한 상점 초기 설정";
  if (me.permissions.has("ManageRoles")) {
    for (const [key, name] of [
      ["TNB_DEMOTE_ROLE", "T&B · 좌천"],
      ["TNB_VIP_ROLE", "T&B · VIP"],
    ]) {
      if (env[key] || guild.roles.cache.some((r) => r.name === name)) continue;
      const role = await guild.roles.create({ name, permissions: [], mentionable: false, reason });
      save(key, role.id);
    }
  }
  if (!me.permissions.has(["ManageChannels", "ManageRoles"])) return;
  const create = async (key, name, type, permissionOverwrites) => {
    if (env[key] || guild.channels.cache.some((c) => c.name === name)) return;
    const ch = await guild.channels.create({
      name,
      type,
      reason,
      permissionOverwrites,
      parent: type === ChannelType.GuildCategory ? undefined : env.TNB_OFFICE_CATEGORY,
    });
    save(key, ch.id);
  };
  await create("TNB_OFFICE_CATEGORY", "T&B · 사내 시설", ChannelType.GuildCategory);
  if (guild.channels.cache.get(env.TNB_OFFICE_CATEGORY)?.type !== ChannelType.GuildCategory) return;
  const bot = { id: me.id, allow: ["ViewChannel", "Connect", "Speak", "ManageChannels"] };
  const restricted = [{ id: guild.id, deny: ["Connect"] }, bot];
  await create("TNB_CELL_CHANNEL", "독방", ChannelType.GuildVoice, restricted);
  await create("TNB_EXILE_CHANNEL", "유배지", ChannelType.GuildVoice, restricted);
  const vip = guild.roles.cache.get(env.TNB_VIP_ROLE);
  if (vip?.editable && vip.permissions.bitfield === 0n)
    await create("TNB_VIP_CHANNEL", "VIP 라운지", ChannelType.GuildVoice, [
      { id: guild.id, deny: ["ViewChannel", "Connect"] },
      bot,
      { id: vip.id, allow: ["ViewChannel", "Connect"] },
    ]);
  await create("TNB_NOTICE_CHANNEL", "사내공고", ChannelType.GuildText, [
    { id: guild.id, deny: ["SendMessages"] },
    { id: me.id, allow: ["ViewChannel", "SendMessages", "ReadMessageHistory"] },
  ]);
}
