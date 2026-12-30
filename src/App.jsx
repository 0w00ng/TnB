import Treasury, { TreasuryArchive } from "./Treasury.jsx";
import { useEffect, useMemo, useState } from "react";
import {
  getVoiceLedgerEventUrl,
  fetchActiveVoiceSessions,
  fetchRecentVoiceSessions,
  fetchVoiceRanking,
  fetchVoiceSummary,
} from "./api/voiceLedgerApi.js";
import { incidents as archiveIncidents } from "./data/incidents.js";

const prism =
  "linear-gradient(90deg,#E85D75 0%,#F2A65A 15%,#F6D365 30%,#7BC96F 45%,#4DB6D7 60%,#4F6BED 76%,#9B5DE5 90%,#F15BB5 100%)";

const memberChartColors = {
  김영웅: "#E85D75",
  김준범: "#F2A65A",
  김지헌: "#F6D365",
  조윤성: "#7BC96F",
  이병하: "#4DB6D7",
  조성범: "#4F6BED",
  남궁홍주: "#9B5DE5",
  권우철: "#F15BB5",
};

const fallbackChartColors = ["#E85D75", "#F2A65A", "#F6D365", "#7BC96F", "#4DB6D7", "#4F6BED", "#9B5DE5", "#F15BB5"];

const buttonMotion =
  "transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(31,36,40,0.12)] active:translate-y-0 active:shadow-none";

function getMemberChartColor(name = "") {
  if (memberChartColors[name]) return memberChartColors[name];
  const index = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % fallbackChartColors.length;
  return fallbackChartColors[index];
}

const navItems = [
  ["Home", "홈", "/"],
  ["Members", "멤버", "/members"],
  ["Archive", "사건기록", "/archive"],
  ["Discord", "디스코드", "/discord"],
  ["Treasury", "내기·계약", "/systems/treasury"],
  ["Meme", "밈기록", "/meme"],
  ["Culture", "문화", "/culture"],
];

const members = [
  {
    name: "김영웅",
    alias: "히어로",
    role: "Business Development Lead",
    department: "Growth & Storyline",
    note: "인천 폰팔이 시절의 현장 감각을 바탕으로 B2B 영업사원까지 올라온 인물. 사람을 읽고 분위기를 만드는 데 강하지만, T&B 안에서는 사건을 만들고 그 사건에 이름을 붙이는 쪽으로 더 자주 쓰인다. 말도 안 되는 상황을 브랜드처럼 보이게 만드는 담당자다.",
    status: "ACTIVE",
    accent: "#E85D75",
  },
  {
    name: "김준범",
    alias: "국보1호비즈니스맨김준범",
    role: "Chief Business Myth Officer",
    department: "Business Myth",
    note: "T&B의 원조 설립자이자 최연장자. 가면과 지방이 잔뜩 껴있는 사람이라는 혹독한 내부 평가를 품고도, 장난처럼 시작된 관계를 하나의 이름 아래 묶어낸 사람이다. 모두가 제멋대로 움직여도 시작점은 결국 김준범으로 기록된다.",
    status: "FOUNDER",
    accent: "#F2A65A",
  },
  {
    name: "김지헌",
    alias: "한량",
    role: "Lifestyle Strategy Advisor",
    department: "Lifestyle Strategy",
    note: "T&B에서 가장 빠르게 헛소리를 잘라내는 현실주의자 계열의 한량. 말은 짧고 건조하지만, 그만큼 대화의 중심을 흐리지 않는다. 농담과 판단 사이를 거칠게 넘나들며 과열된 분위기를 눌러주는 차가운 균형축이다.",
    status: "CORE",
    accent: "#F6D365",
  },
  {
    name: "조윤성",
    alias: "조선팔도최고의명의조더제너럴윤킹갓성",
    role: "General Medical Commander",
    department: "Analysis & Reaction",
    note: "귀공자 출신의 분위기를 가진 날카로운 분석가. 하지만 T&B의 천박함이 점점 물들어가고 있다. 상황이 이상하게 흘러가면 가장 먼저 감지하고, 빠른 리액션과 정교한 태클로 분위기를 살린다.",
    status: "CORE",
    accent: "#7BC96F",
  },
  {
    name: "이병하",
    alias: "병하",
    role: "Operations Member",
    department: "Ground Operations",
    note: "현실의 무게를 아는 실전형 멤버. 과하게 나서지는 않지만 필요한 순간에 반응하고, T&B의 장난스러운 분위기에 현실적인 질감을 더한다. 조용히 밑단을 받쳐주는 운영자 같은 존재다.",
    status: "ACTIVE",
    accent: "#4DB6D7",
  },
  {
    name: "조성범",
    alias: "담소 녹번점",
    role: "Nerd Fashion Risk Manager",
    department: "Risk & Unreleased Product",
    note: "묘하게 여유 있는 배경과 다듬어지지 않은 너드미를 동시에 가진 멤버. 패션은 종종 T&B의 리스크 관리 대상이 되지만, 그 어설픔마저 캐릭터가 된다. 지금은 자기만의 다음 챕터를 준비하는 중이며 연애 시장에서는 아직 미출시 상태다.",
    status: "UNRELEASED",
    accent: "#4F6BED",
  },
  {
    name: "남궁홍주",
    alias: "궁",
    role: "Royal Protocol Officer",
    department: "Protocol & Mood",
    note: "감정선이 깊고 예측하기 어려운 분위기를 가진 인물. 가끔은 위태롭고 가끔은 지나치게 솔직하지만, 그 불안정함이 T&B 안에서 독특한 존재감을 만든다. 위험하지만 묘하게 빠져드는 캐릭터다.",
    status: "ROYAL",
    accent: "#9B5DE5",
  },
  {
    name: "권우철",
    alias: "우철",
    role: "Nominal Leader / RTL Code Monkey",
    department: "Symbolic Leadership",
    note: "T&B의 명목상 리더이자 가장 강력한 내부 밈의 보유자. 나름 RTL 엔지니어지만 조직 안에서는 코드몽키 취급을 받는다. 리더십보다는 상징성으로 살아남았고, 권위보다 똥으로 더 정확히 기억된다.",
    status: "NOMINAL",
    accent: "#F15BB5",
    hiddenBadge: "똥",
  },
];

const modules = [
  {
    code: "01",
    title: "Founding Members Registry",
    label: "멤버 등록소",
    description: "멤버별 역할, 별명, 캐릭터성을 공식 인물 등록소처럼 정리합니다.",
    href: "/members",
    status: "ACTIVE",
  },
  {
    code: "02",
    title: "Internal Mythology Archive",
    label: "사건 아카이브",
    description: "대화에서 파생된 사건과 내부 밈을 case file 형식으로 보관합니다.",
    href: "/archive",
    status: "ARCHIVE",
  },
  {
    code: "03",
    title: "Presence Tracking System",
    label: "디스코드 운영",
    description: "음성채널 체류시간과 활동 로그를 내부 운영 데이터처럼 보여줍니다.",
    href: "/discord",
    status: "LIVE API",
  },
  {
    code: "04",
    title: "T&B Treasury",
    label: "내기·계약",
    description: "내기와 용병 계약, 권한 상점과 사내 정치에 참여하세요.",
    href: "/systems/treasury",
    status: "BETA",
  },
  {
    code: "05",
    title: "Internal Meme Intelligence",
    label: "밈 기록소",
    description: "사라지면 안 되는 이상한 표현과 별명을 archive index로 정리합니다.",
    href: "/meme",
    status: "ARCHIVE",
  },
];

// Only the existing production archive includes the originally displayed excerpts.
const excerpts = import.meta.glob("./data/incidentLogs.local.json", { eager:true, import:"default" });
const incidentFiles = archiveIncidents.map((incident, index) => ({
  no: String(index + 1).padStart(3, "0"),
  title: incident.englishTitle,
  korean: incident.title,
  people: incident.members.join(", "),
  summary: incident.summary,
  verdict: incident.verdict,
  interpretation: incident.officialInterpretation,
  severity: incident.severity,
  tag: incident.category,
  date: incident.date,
  logs: excerpts["./data/incidentLogs.local.json"]?.[incident.id] || [],
}));

const memes = [
  ["M-001", "연애 시장 미출시", "제품 출시 문법으로 특정 멤버의 상태를 포장하는 내부 표현.", "#4F6BED"],
  ["M-002", "똥", "권우철 관련 농담을 대놓고 유치하지 않게 숨기는 작은 내부 마크.", "#8B5E3C"],
  ["M-003", "Hero Time", "시간 약속이 흔들릴 때 등장하는 비공식 타임존 개념.", "#E85D75"],
  ["M-004", "Officially Unofficial", "공식처럼 굴지만 실제로는 아무 효력이 없는 T&B식 운영 태도.", "#9B5DE5"],
  ["M-005", "Crew Record", "대화, 여행, 게임, 디스코드가 모두 기록 자산이 되는 세계관 키워드.", "#4DB6D7"],
  ["M-006", "TnB OS", "친구들끼리 만든 장난을 시스템처럼 확장하는 프로젝트 이름.", "#7BC96F"],
];

const manifesto = [
  ["Private Company. Real Brotherhood.", "회사는 아니지만, 관계를 다루는 태도만큼은 진지합니다."],
  ["Built on chaos, trust, and belief.", "장난과 소동이 많아도, 밑바닥에는 신뢰와 믿음이 있습니다."],
  ["We are not official. We are permanent.", "공식 조직은 아니지만, 오래 남는 사람들의 기록입니다."],
  ["Chaos is temporary. Brotherhood is archived.", "소동은 지나가도, 같이 버틴 시간은 아카이브에 남습니다."],
];

function navigate(path) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path;
}

function PrismLine({ className = "" }) {
  return <div className={`h-px w-full ${className}`} style={{ background: prism }} />;
}

function Badge({ children }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[#1F2428]/10 bg-[#ECE7DF]/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#1F2428]">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: prism }} />
      {children}
    </span>
  );
}

function LogoMark({ compact = false }) {
  return (
    <button onClick={() => navigate("/")} className="group text-left">
      <div className="font-serif text-3xl font-semibold tracking-tight text-[#18212F] sm:text-4xl">
        T&B
      </div>
      {!compact && (
        <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.45em] text-[#1F2428]/70">
          Trust and Believe
        </div>
      )}
      <PrismLine className="mt-2 opacity-80 transition group-hover:opacity-100" />
    </button>
  );
}

function Header({ path }) {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-[#1F2428]/10 bg-[#F8F4EE]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1680px] items-center justify-between px-5 py-4 lg:px-8 2xl:px-12">
        <LogoMark compact />
        <nav className="hidden items-center gap-1 lg:flex">
          {navItems.map(([english, korean, href]) => (
            <button
              key={href}
              onClick={() => navigate(href)}
              className={`relative rounded-full px-4 py-2 text-sm font-medium transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#ECE7DF] hover:shadow-[0_10px_22px_rgba(31,36,40,0.08)] active:translate-y-0 ${
                path === href ? "text-[#111827]" : "text-[#1F2428]/66"
              }`}
            >
              {korean}
              {path === href && (
                <span className="absolute inset-x-4 -bottom-[17px] h-[2px]" style={{ background: prism }} />
              )}
              <span className="sr-only">{english}</span>
            </button>
          ))}
        </nav>
        <button
          onClick={() => setOpen((value) => !value)}
          className={`rounded-full border border-[#1F2428]/15 px-4 py-2 text-sm font-semibold text-[#1F2428] hover:bg-[#ECE7DF] lg:hidden ${buttonMotion}`}
        >
          메뉴
        </button>
      </div>
      {open && (
        <div className="border-t border-[#1F2428]/10 bg-[#F8F4EE] px-5 py-3 lg:hidden">
          <div className="grid gap-2">
            {navItems.map(([, korean, href]) => (
              <button
                key={href}
                onClick={() => {
                  setOpen(false);
                  navigate(href);
                }}
                className={`rounded-2xl border border-[#1F2428]/10 bg-[#F4EFE7] px-4 py-3 text-left text-sm font-semibold text-[#1F2428] hover:border-[#1F2428]/25 hover:bg-[#ECE7DF] ${buttonMotion}`}
              >
                {korean}
              </button>
            ))}
          </div>
        </div>
      )}
    </header>
  );
}

function PageShell({ path, children }) {
  return (
    <div className="min-h-screen bg-[#F4EFE7] text-[#1F2428]">
      <div className="fixed inset-0 -z-10 bg-[radial-gradient(circle_at_12%_10%,rgba(255,255,255,0.95),transparent_32%),radial-gradient(circle_at_90%_12%,rgba(232,221,207,0.85),transparent_30%),linear-gradient(180deg,#F8F4EE_0%,#F4EFE7_45%,#ECE7DF_100%)]" />
      <div className="fixed inset-0 -z-10 opacity-[0.16] [background-image:linear-gradient(rgba(31,36,40,.18)_1px,transparent_1px),linear-gradient(90deg,rgba(31,36,40,.16)_1px,transparent_1px)] [background-size:72px_72px]" />
      <Header path={path} />
      {children}
      <Footer />
    </div>
  );
}

function SectionHeader({ eyebrow, title, copy }) {
  return (
    <div className="grid gap-5 border-b border-[#1F2428]/12 pb-8 md:grid-cols-[0.7fr_1.3fr] md:items-end">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#1F2428]/55">{eyebrow}</p>
        <h2 className="mt-3 font-serif text-4xl leading-tight text-[#18212F] md:text-5xl">{title}</h2>
      </div>
      {copy && <p className="max-w-3xl text-base leading-8 text-[#1F2428]/68">{copy}</p>}
    </div>
  );
}

function PaperCard({ children, className = "" }) {
  return (
    <article className={`group relative overflow-hidden rounded-[22px] border border-[#1F2428]/12 bg-[#F8F4EE]/84 shadow-[0_18px_55px_rgba(31,36,40,0.08)] ${className}`}>
      <PrismLine />
      {children}
    </article>
  );
}

function HomePage({ path }) {
  return (
    <PageShell path={path}>
      <main>
        <section className="mx-auto grid max-w-[1440px] gap-12 px-5 py-16 md:grid-cols-[1.05fr_0.95fr] md:py-24 lg:px-8 2xl:gap-16 2xl:px-10 2xl:py-28">
          <div className="flex flex-col justify-between">
            <div>
              <div className="mb-10 flex items-center justify-between border-b border-[#1F2428]/16 pb-5 text-[11px] font-semibold uppercase tracking-[0.32em] text-[#1F2428]/60">
                <span>T&B</span>
                <span>Identity System</span>
              </div>
              <LogoMark />
              <h1 className="mt-12 max-w-4xl font-serif text-6xl leading-[0.98] text-[#18212F] md:text-7xl xl:text-[5.5rem]">
                Private Company.
                <br />
                Real Brotherhood.
              </h1>
              <p className="mt-8 text-sm font-semibold uppercase tracking-[0.28em] text-[#1F2428]/72">
                Built on chaos, trust, and belief.
              </p>
              <p className="mt-7 max-w-2xl text-lg leading-9 text-[#1F2428]/72">
                T&B는 친구들끼리 만든 가상회사이자 프라이빗 크루입니다. 내부 밈,
                사건, 게임, 디스코드, 여행, 대화 기록을 하나의 회사 세계관처럼
                정리합니다.
              </p>
              <div className="mt-10 flex flex-col flex-wrap gap-3 sm:flex-row">
                <button onClick={() => navigate("/members")} className={`rounded-full bg-[#1F2428] px-6 py-3 text-sm font-semibold text-[#F8F4EE] hover:bg-[#111827] ${buttonMotion}`}>
                  멤버 보기
                </button>
                <button onClick={() => navigate("/archive")} className={`rounded-full border border-[#1F2428]/25 px-6 py-3 text-sm font-semibold text-[#1F2428] hover:border-[#1F2428]/45 hover:bg-[#ECE7DF] ${buttonMotion}`}>
                  사건 아카이브
                </button>
                <button onClick={() => navigate("/discord")} className={`rounded-full border border-[#1F2428]/25 px-6 py-3 text-sm font-semibold text-[#1F2428] hover:border-[#1F2428]/45 hover:bg-[#ECE7DF] ${buttonMotion}`}>
                  디스코드 시스템
                </button>
                <button onClick={() => navigate("/systems/treasury")} className={`rounded-full border border-[#1F2428]/25 px-6 py-3 text-sm font-semibold hover:bg-[#ECE7DF] ${buttonMotion}`}>
                  내기·계약
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <PaperCard className="md:col-span-2">
              <div className="grid gap-8 p-7 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <Badge>MEMBERSHIP CARD</Badge>
                  <div className="mt-10 font-serif text-6xl text-[#18212F]">T&B</div>
                  <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.36em] text-[#1F2428]/66">
                    Trust and Believe
                  </p>
                  <p className="mt-10 text-xs font-semibold uppercase tracking-[0.22em] text-[#1F2428]/60">
                    Private Company. Real Brotherhood.
                  </p>
                </div>
                <div className="rounded-2xl border border-[#1F2428]/12 bg-[#ECE7DF]/70 p-5 text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[#1F2428]/55">Member</p>
                  <p className="mt-2 font-mono text-sm text-[#18212F]">0017</p>
                </div>
              </div>
            </PaperCard>
            {modules.map((module) => (
              <PaperCard key={module.code} className={module.code==="05"?"min-h-[190px] md:col-span-2":"min-h-[230px]"}>
                <button onClick={() => navigate(module.href)} className="flex h-full w-full flex-col p-6 text-left transition-transform duration-200 group-hover:-translate-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-[#1F2428]/52">FILE {module.code}</span>
                    <span className="rounded-full bg-[#ECE7DF] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#1F2428]/65">
                      {module.status}
                    </span>
                  </div>
                  <h3 className="mt-8 font-serif text-3xl text-[#18212F]">{module.title}</h3>
                  <p className="mt-3 text-sm font-semibold text-[#1F2428]/70">{module.label}</p>
                  <p className="mt-5 text-sm leading-7 text-[#1F2428]/62">{module.description}</p>
                </button>
              </PaperCard>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-[1440px] px-5 py-12 lg:px-8 2xl:px-10">
          <div className="border-b border-[#1F2428]/12 pb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#1F2428]/55">04 System Gateway</p>
            <div className="mt-4 grid gap-6 lg:grid-cols-[0.85fr_1.15fr] lg:items-end">
              <h2 className="max-w-3xl font-serif text-4xl leading-tight text-[#18212F] md:text-5xl">
                T&B 시스템 게이트웨이
              </h2>
              <p className="max-w-4xl text-base leading-8 text-[#1F2428]/68 lg:justify-self-end">
                정돈된 내부 포털처럼 보이지만, 내용은 친구들의 세계관입니다. 멤버, 사건, 디스코드 활동, 밈 기록, 문화 선언문으로 바로 이동할 수 있습니다.
              </p>
            </div>
          </div>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {[
              ["Internal Archive", "사건과 밈을 문서처럼 보관합니다."],
              ["Modern Crew Operating System", "디스코드와 멤버 활동을 운영 데이터처럼 정리합니다."],
              ["Prismatic Identity", "무지개는 큰 배경이 아니라 얇은 신호로만 사용합니다."],
            ].map(([title, copy]) => (
              <PaperCard key={title}>
                <div className="p-6">
                  <h3 className="font-serif text-2xl text-[#18212F]">{title}</h3>
                  <p className="mt-4 text-sm leading-7 text-[#1F2428]/64">{copy}</p>
                </div>
              </PaperCard>
            ))}
          </div>
        </section>
      </main>
    </PageShell>
  );
}

function MembersPage({ path }) {
  return (
    <PageShell path={path}>
      <main className="mx-auto max-w-[1680px] px-5 py-16 lg:px-8 2xl:px-12">
        <SectionHeader
          eyebrow="01 Crew Record"
          title="Founding Members Registry"
          copy="T&B의 멤버들은 단순한 친구 목록이 아닙니다. 각자의 역할, 별명, 약점, 오래된 농담을 가진 조직의 인물 기록입니다."
        />
        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {members.map((member, index) => (
            <PaperCard key={member.name} className="min-h-[410px]">
              <div className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-[#1F2428]/48">MEMBER {String(index + 1).padStart(4, "0")}</p>
                    <h2 className="mt-5 font-serif text-4xl text-[#18212F]">{member.name}</h2>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#1F2428]/55">
                      {member.status}
                    </p>
                  </div>
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: member.accent }} />
                </div>
                <div className="mt-8 space-y-5 border-t border-[#1F2428]/10 pt-6">
                  <Info label="Alias" value={member.alias} />
                  <Info label="Role" value={member.role} />
                  <Info label="Department" value={member.department} />
                </div>
                <p className="mt-7 text-sm leading-7 text-[#1F2428]/68">{member.note}</p>
                {member.hiddenBadge && (
                  <span className="mt-5 inline-flex rounded-full border border-[#2A211B]/15 bg-[#E8DDCF] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#2A211B]/70">
                    {member.hiddenBadge}
                  </span>
                )}
              </div>
            </PaperCard>
          ))}
        </div>
      </main>
    </PageShell>
  );
}

function Info({ label, value }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1F2428]/45">{label}</p>
      <p className="mt-1 text-sm font-semibold text-[#1F2428]">{value}</p>
    </div>
  );
}

function ArchivePage({ path }) {
  const [selected, setSelected] = useState(incidentFiles[0]);

  return (
    <PageShell path={path}>
      <main className="mx-auto max-w-[1680px] px-5 py-16 lg:px-8 2xl:px-12">
        <SectionHeader
          eyebrow="02 Incident Files"
          title="Internal Mythology Archive"
          copy="대화에서 시작된 이상한 사건들이 시간이 지나면 조직의 기록이 됩니다. T&B의 사건 파일은 과장, 기억, 조롱, 그리고 약간의 진실로 구성됩니다."
        />
        <TreasuryArchive />
        <div className="mt-10 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          <div className="grid gap-4">
            {incidentFiles.map((file) => (
              <button key={file.no} onClick={() => setSelected(file)} className="group text-left">
                <PaperCard className={`${selected.no === file.no ? "ring-2 ring-[#1F2428]/18" : ""} transition-all duration-200 group-hover:-translate-y-1 group-hover:border-[#1F2428]/25 group-hover:shadow-[0_20px_45px_rgba(31,36,40,0.12)]`}>
                  <div className="p-6">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-[#1F2428]/50">FILE {file.no}</span>
                      <span className="rounded-full bg-[#ECE7DF] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#1F2428]/60">
                        {file.severity}
                      </span>
                    </div>
                    <h3 className="mt-5 font-serif text-3xl text-[#18212F]">{file.korean}</h3>
                    <p className="mt-3 text-sm leading-7 text-[#1F2428]/65">{file.summary}</p>
                  </div>
                </PaperCard>
              </button>
            ))}
          </div>
          <PaperCard className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
            <div className="p-7">
              <Badge>INCIDENT REPORT</Badge>
              <div className="mt-8 flex items-center justify-between border-b border-[#1F2428]/12 pb-5">
                <div>
                  <p className="font-mono text-xs text-[#1F2428]/50">ARCHIVE NO. {selected.no}</p>
                  <h2 className="mt-3 font-serif text-5xl text-[#18212F]">{selected.korean}</h2>
                </div>
              </div>
              <div className="mt-7 grid gap-5 sm:grid-cols-2">
                <Info label="English Title" value={selected.title} />
                <Info label="Date" value={selected.date} />
                <Info label="Involved Members" value={selected.people} />
                <Info label="Archive Tag" value={selected.tag} />
                <Info label="Severity" value={selected.severity} />
              </div>
              <p className="mt-8 text-base leading-8 text-[#1F2428]/70">{selected.summary}</p>
              <div className="mt-8 rounded-2xl border border-[#1F2428]/10 bg-[#ECE7DF]/55 p-5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1F2428]/45">Internal Evaluation</p>
                <p className="mt-3 text-sm leading-7 text-[#1F2428]/70">{selected.interpretation}</p>
                <p className="mt-4 text-sm font-semibold leading-7 text-[#18212F]">{selected.verdict}</p>
              </div>
              {selected.logs.length > 0 && (
                <div className="mt-6 rounded-2xl border border-[#1F2428]/10 bg-[#F8F4EE]/70 p-5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1F2428]/45">
                    Extracted Communication Log
                  </p>
                  <div className="mt-4 space-y-3">
                    {selected.logs.slice(0, 5).map((log, index) => (
                      <div key={`${log.speaker}-${log.time}-${index}`} className="rounded-xl border border-[#1F2428]/10 bg-[#ECE7DF]/45 p-4">
                        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#1F2428]/55">
                          <span>{log.time}</span>
                          <span className="h-1 w-1 rounded-full bg-[#1F2428]/30" />
                          <span className="text-[#18212F]">{log.speaker}</span>
                        </div>
                        <p className="mt-2 text-sm leading-7 text-[#1F2428]/72">{log.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </PaperCard>
        </div>
      </main>
    </PageShell>
  );
}

function DiscordPage({ path }) {
  const [range, setRange] = useState("total");
  const [summary, setSummary] = useState(null);
  const [ranking, setRanking] = useState([]);
  const [recent, setRecent] = useState([]);
  const [active, setActive] = useState([]);
  const [status, setStatus] = useState("loading");

  async function load() {
    try {
      const [summaryData, rankingData, recentData, activeData] = await Promise.all([
        fetchVoiceSummary(),
        fetchVoiceRanking(range),
        fetchRecentVoiceSessions(),
        fetchActiveVoiceSessions(),
      ]);
      setSummary(summaryData);
      setRanking(rankingData);
      setRecent(recentData);
      setActive(activeData);
      setStatus("connected");
    } catch {
      setSummary(null);
      setActive([]);
      setRanking([]);
      setRecent([]);
      setStatus("failed");
    }
  }

  useEffect(() => {
    let source;
    const sync = () => {
      source?.close();
      if (document.hidden) return;
      load();
      source = new EventSource(getVoiceLedgerEventUrl());
      source.addEventListener("voice-ledger-update", load);
    };
    sync();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 60000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      source?.close();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [range]);

  const cards = [
    ["Today Presence", summary?.todayTotalLabel || "확인 중", "오늘 음성채널 체류시간"],
    ["Weekly Voice Time", summary?.weekTotalLabel || "확인 중", "최근 7일 누적"],
    ["Top Member", summary?.mostActiveMember || "기록 없음", "가장 강한 존재감"],
    ["Active Sessions", `${summary?.activeSessionCount ?? 0}개`, "현재 접속 중"],
  ];

  const chartRows = useMemo(() => {
    const source = ranking.map((item) => ({
      label: item.displayName,
      value: item.totalSeconds,
      valueLabel: item.totalTimeLabel,
      detail: `${item.sessionCount}회 · ${item.mainChannel}`,
    }));
    const maxValue = Math.max(...source.map((item) => item.value), 0);
    return source.slice(0, 7).map((item, index) => ({
      ...item,
      color: getMemberChartColor(item.label),
      percent: maxValue ? Math.max(10, Math.round((item.value / maxValue) * 100)) : 0,
    }));
  }, [ranking]);

  const chartTitle = "Member Activity Chart";
  const chartDescription = "선택한 기간의 멤버별 누적 체류시간입니다.";

  return (
    <PageShell path={path}>
      <main className="mx-auto max-w-[1680px] px-5 py-16 lg:px-8 2xl:px-12">
        <SectionHeader
          eyebrow="03 Presence Tracking"
          title="Presence Tracking System"
          copy="디스코드 음성채널 접속 시간과 활동 기록을 기간별로 확인하세요."
        />
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Badge>{status === "connected" ? "API CONNECTED" : status === "failed" ? "API 연결 실패" : "불러오는 중"}</Badge>
          {["total", "today", "week", "month"].map((key) => (
            <button
              key={key}
              onClick={() => setRange(key)}
              className={`rounded-full border px-4 py-2 text-sm font-semibold ${buttonMotion} ${
                range === key ? "border-[#1F2428] bg-[#1F2428] text-[#F8F4EE]" : "border-[#1F2428]/15 text-[#1F2428]/70"
              }`}
            >
              {key === "today" ? "오늘" : key === "week" ? "7일" : key === "month" ? "30일" : "전체"}
            </button>
          ))}
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-4">
          {cards.map(([title, value, desc]) => (
            <PaperCard key={title}>
              <div className="p-5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1F2428]/45">{title}</p>
                <p className="mt-5 font-serif text-4xl text-[#18212F]">{value}</p>
                <p className="mt-3 text-sm text-[#1F2428]/58">{desc}</p>
              </div>
            </PaperCard>
          ))}
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
          <PaperCard>
            <div className="p-6">
              <div className="flex items-center justify-between border-b border-[#1F2428]/10 pb-4">
                <h2 className="font-serif text-3xl text-[#18212F]">Member Activity Ranking</h2>
                <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[#1F2428]/45">Live Table</span>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="text-[11px] uppercase tracking-[0.18em] text-[#1F2428]/45">
                    <tr>{["순위", "멤버", "체류시간", "세션", "주요 채널", "상태"].map((h) => <th key={h} className="border-b border-[#1F2428]/10 py-3">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {ranking.length ? ranking.map((row) => (
                      <tr key={`${row.rank}-${row.displayName}`} className="border-b border-[#1F2428]/8">
                        <td className="py-4 font-mono">{row.rank}</td>
                        <td className="py-4 font-semibold">{row.displayName}</td>
                        <td className="py-4">{row.totalTimeLabel}</td>
                        <td className="py-4">{row.sessionCount}</td>
                        <td className="py-4">{row.mainChannel}</td>
                        <td className="py-4">{row.status}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan="6" className="py-10 text-center text-[#1F2428]/55">오늘 기록된 랭킹 데이터가 없습니다.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </PaperCard>
          <PaperCard>
            <div className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-serif text-3xl text-[#18212F]">{chartTitle}</h2>
                  <p className="mt-3 text-sm leading-7 text-[#1F2428]/60">{chartDescription}</p>
                </div>
                <span className="rounded-full border border-[#1F2428]/10 bg-[#ECE7DF]/70 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#1F2428]/55">
                  {range}
                </span>
              </div>
              {chartRows.length ? (
                <>
                  <div className="mt-8 flex h-56 items-end gap-3 border-b border-[#1F2428]/12 pb-0">
                    {chartRows.map((item) => (
                      <div key={item.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                        <div className="mb-3 text-center opacity-0 transition group-hover:opacity-100">
                          <p className="whitespace-nowrap rounded-full border border-[#1F2428]/10 bg-[#F8F4EE] px-2 py-1 text-[10px] font-semibold text-[#1F2428]/70 shadow-sm">
                            {item.valueLabel}
                          </p>
                        </div>
                        <div
                          className="relative flex w-full items-end justify-center overflow-hidden rounded-t-full transition-all duration-500"
                          style={{
                            height: `${item.percent}%`,
                            background: `linear-gradient(180deg, ${item.color}, rgba(255,255,255,0.22))`,
                          }}
                        >
                          <span className="mb-3 max-w-full truncate px-1 text-[11px] font-bold text-[#111827] drop-shadow-[0_1px_0_rgba(255,255,255,0.45)] [writing-mode:vertical-rl] sm:[writing-mode:horizontal-tb]">
                            {item.label}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 grid gap-4">
                    {chartRows.map((item) => (
                      <div key={item.label} className="grid gap-2 text-sm">
                        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                            <span className="truncate font-semibold text-[#18212F]">{item.label}</span>
                          </div>
                          <span className="whitespace-nowrap text-[#1F2428]/58">{item.valueLabel} · {item.detail}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#ECE7DF]">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${item.percent}%`,
                              background: `linear-gradient(90deg, ${item.color}, rgba(79,107,237,0.62))`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="mt-8 rounded-2xl border border-[#1F2428]/10 bg-[#ECE7DF]/45 p-6 text-sm text-[#1F2428]/55">
                  선택한 기간에 표시할 차트 데이터가 없습니다.
                </div>
              )}
            </div>
          </PaperCard>
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <LogList title="현재 접속 중" rows={active} empty="현재 접속 중인 멤버가 없습니다." />
          <LogList title="최근 완료 로그" rows={recent} empty="최근 완료된 세션이 없습니다." />
        </div>
      </main>
    </PageShell>
  );
}

function LogList({ title, rows, empty }) {
  return (
    <PaperCard>
      <div className="p-6">
        <h2 className="font-serif text-3xl text-[#18212F]">{title}</h2>
        <div className="mt-5 space-y-3">
          {rows.length ? rows.slice(0, 7).map((row, index) => (
            <div key={index} className="rounded-2xl border border-[#1F2428]/10 bg-[#ECE7DF]/45 p-4">
              <div className="flex items-center justify-between gap-4">
                <p className="font-semibold text-[#18212F]">{row.displayName || row.username}</p>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#1F2428]/45">{row.channelName}</p>
              </div>
              <p className="mt-2 text-sm text-[#1F2428]/60">{row.durationLabel || row.currentDurationLabel || "기록 중"}</p>
            </div>
          )) : <p className="rounded-2xl border border-[#1F2428]/10 bg-[#ECE7DF]/45 p-5 text-sm text-[#1F2428]/55">{empty}</p>}
        </div>
      </div>
    </PaperCard>
  );
}

function MemePage({ path }) {
  return (
    <PageShell path={path}>
      <main className="mx-auto max-w-[1680px] px-5 py-16 lg:px-8 2xl:px-12">
        <SectionHeader
          eyebrow="04 Meme Intelligence"
          title="Internal Meme Intelligence System"
          copy="밈을 박물관이나 기록보관소처럼 정리했습니다. 내용은 웃기지만, 레이아웃은 차분한 gallery archive 톤을 유지합니다."
        />
        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {memes.map(([code, title, desc, color]) => (
            <PaperCard key={code} className="min-h-[260px]">
              <div className="p-6">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-[#1F2428]/45">{code}</span>
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
                </div>
                <h2 className="mt-10 font-serif text-4xl text-[#18212F]">{title}</h2>
                <p className="mt-5 text-sm leading-7 text-[#1F2428]/66">{desc}</p>
              </div>
            </PaperCard>
          ))}
        </div>
      </main>
    </PageShell>
  );
}

function CulturePage({ path }) {
  return (
    <PageShell path={path}>
      <main className="mx-auto max-w-[1280px] px-5 py-16 lg:px-8 2xl:px-12">
        <SectionHeader
          eyebrow="05 Trust Protocol"
          title="T&B Manifesto"
          copy="T&B의 선언문, 문화, 내부 규율을 editorial page처럼 정리했습니다. 공식은 아니지만 오래 남는 팀의 태도를 담았습니다."
        />
        <div className="mx-auto mt-12 max-w-[1120px] space-y-5">
          {manifesto.map(([line, copy], index) => (
            <PaperCard key={line}>
              <div className="grid gap-6 p-7 md:grid-cols-[180px_1fr] md:items-center">
                <p className="font-mono text-xs text-[#1F2428]/45">CLAUSE {String(index + 1).padStart(2, "0")}</p>
                <div>
                  <h2 className="font-serif text-4xl text-[#18212F] md:text-5xl">{line}</h2>
                  <p className="mt-4 text-base leading-8 text-[#1F2428]/66">{copy}</p>
                </div>
              </div>
            </PaperCard>
          ))}
        </div>
      </main>
    </PageShell>
  );
}

function Footer() {
  return (
    <footer className="mx-auto max-w-[1680px] px-5 py-12 lg:px-8 2xl:px-12">
      <div className="border-t border-[#1F2428]/14 pt-6">
        <div className="flex flex-col gap-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#1F2428]/55 md:flex-row md:items-center md:justify-between">
          <span>Private Club</span>
          <span>Internal Archive</span>
          <span>Modern Crew Operating System</span>
          <span>trustandbelieve.co</span>
        </div>
      </div>
    </footer>
  );
}

export default function App() {
  const path = usePath();

  if (path === "/systems/treasury") return <PageShell path={path}><Treasury /></PageShell>;
  if (path === "/members") return <MembersPage path={path} />;
  if (path === "/archive") return <ArchivePage path={path} />;
  if (path === "/discord" || path === "/systems/voice-ledger") return <DiscordPage path={path} />;
  if (path === "/meme") return <MemePage path={path} />;
  if (path === "/culture") return <CulturePage path={path} />;
  return <HomePage path="/" />;
}
