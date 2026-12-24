"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Area, Locality, PublicDealer, Property } from "@/lib/types";
import { fmt, capFirst } from "@/lib/format";
import { TENANT_PREFERENCES } from "@/lib/constants";
import { CommissionCompareSlider } from "@/components/CommissionBadge";

type Props = { properties: Property[]; dealers: PublicDealer[]; areas: Area[]; localities?: Locality[] };
type Tab = "sale" | "rent" | "PG" | "newProjects" | "Shop";
const TABS: Tab[] = ["sale", "rent", "PG", "newProjects", "Shop"];
type GateCtx = { kind?: "dealer"; propId?: number; dealerId?: number; title: string; dealerName?: string; price?: number; propType?: "sale" | "rent" };
type ChatMsg =
  | { who: "bot" | "me"; text: string }
  | { who: "bot"; dealers: PublicDealer[] }
  | { who: "bot"; cards: Property[] };

const COACH_AREA_IMG = "https://images.unsplash.com/photo-1560518883-ce09059eeffa?w=800&q=80";

// The area photos in public/areas/*.jpg are marketing posters — the
// locality name is baked into the pixels, not CSS text. object-fit:cover
// alone can't crop it out (the source is wider than the 4:3 card, so
// object-position's vertical component has zero effect — height already
// fills the card exactly). Each entry here zooms + re-centers the image via
// transform so the card shows the actual building instead of the giant
// name text. Tuned per-photo by eye; a locality with no entry (no usable
// building region in its source photo — see New Rajeev Gandhi Nagar) falls
// back to a plain gradient card instead of a blurry, illegible crop.
const AREA_PHOTO_CROP: Record<string, { originX: string; originY: string; scale: number }> = {
  "Rajeev Gandhi Nagar": { originX: "50%", originY: "72%", scale: 2.3 },
  "Talwandi": { originX: "50%", originY: "68%", scale: 2.0 },
  "Vigyan Nagar": { originX: "50%", originY: "68%", scale: 2.1 },
  "Mahaveer Nagar": { originX: "50%", originY: "70%", scale: 2.2 },
  "Indira Vihar": { originX: "50%", originY: "65%", scale: 1.9 },
  "Jawahar Nagar": { originX: "50%", originY: "70%", scale: 2.2 },
  "Kunhadi": { originX: "50%", originY: "55%", scale: 1.4 },
};

// Any ptype that counts as "Commercial" for the Commercial tab's base
// membership filter — Property type then narrows within this set.
const COMMERCIAL_PTYPES = ["Shop", "Office", "Showroom", "Warehouse-Godown"];

// Parses the encoded budget values from budgetOptions()/COMMERCIAL_BUDGET_OPTIONS:
// a plain number = "under X", a trailing "+" = "X or above", "min-max" = an
// inclusive range. One parser shared by every tab's budget filter.
function matchesBudget(price: number, encoded: string): boolean {
  if (!encoded) return true;
  if (encoded.endsWith("+")) return price >= Number(encoded.slice(0, -1));
  if (encoded.includes("-")) {
    const [min, max] = encoded.split("-").map(Number);
    return price >= min && price <= max;
  }
  return price <= Number(encoded);
}

// Rent's Configuration options depend on the selected Property type.
// Room has no matching field on the homepage's Property type yet (see the
// state-declaration comment above) — its options render for selection but
// don't narrow the list.
const RENT_CONFIG_OPTIONS: Record<string, [string, string][]> = {
  Room: [
    ["single", "Single Room"],
    ["double", "Double Room"],
    ["single-kitchen", "Single Room + Kitchen"],
    ["double-kitchen", "Double Room + Kitchen"],
  ],
  Flat: [["1", "1 BHK"], ["2", "2 BHK"], ["3", "3 BHK"], ["4", "4 BHK+"]],
  House: [["1", "1 BHK"], ["2", "2 BHK"], ["3", "3 BHK"], ["4", "4 BHK+"]],
};

// Commercial's Budget scale depends on Listing type — rent is priced
// per month, sale is a total price, so the two scales can't be merged
// into one neutral list without being ambiguous.
const COMMERCIAL_BUDGET_OPTIONS: Record<string, [string, string][]> = {
  Rent: [
    ["", "Any Budget"],
    ["25000", "Under ₹25k/month"],
    ["50000", "₹25k–50k/month"],
    ["100000", "₹50k–1L/month"],
    ["1000000000", "Above ₹1L/month"],
  ],
  Sale: [
    ["", "Any Budget"],
    ["2500000", "Under ₹25L"],
    ["5000000", "₹25L–50L"],
    ["10000000", "₹50L–1Cr"],
    ["1000000000", "Above ₹1Cr"],
  ],
};

// Homepage "who are you" shortcuts — a generic, config-driven entry-point
// system per the Family Rentals research report: each entry just opens a
// tab and optionally pre-sets a filter already wired into the search
// widget (currently only tenantPreference, on the Rent tab). Only the two
// categories with real supply today (Student Accommodation, Buy) render as
// full featured cards; the rest render as inactive "coming soon" chips —
// same ShortcutBase shape, so promoting a chip to a featured card later is
// adding the extra display fields (badge/desc/cta/gradient) and moving the
// object between the two arrays below, not restructuring the section.
type ShortcutBase = {
  key: string;
  tab: Tab;
  presetTenantPref?: string;
  label: string;
  icon: (props: { className?: string }) => JSX.Element;
};
type FeaturedShortcut = ShortcutBase & {
  badge: string;
  desc: string;
  cta: string;
  gradient: string;
};

function CapIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 2 8l10 5 10-5-10-5Z" />
      <path d="M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5" />
      <path d="M22 8v6" />
    </svg>
  );
}
function HomeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" />
    </svg>
  );
}
function FamilyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="7" r="3" />
      <circle cx="17" cy="8.5" r="2.2" />
      <path d="M2.5 21c0-4 2.9-6.5 6.5-6.5s6.5 2.5 6.5 6.5" />
      <path d="M15.3 15.2c2.4.4 4.2 2.4 4.2 5.3" />
    </svg>
  );
}
function BriefcaseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="7" width="18" height="12" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M3 12h18" />
    </svg>
  );
}
function BuildingIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <path d="M9 8h1M14 8h1M9 12h1M14 12h1M9 16h1M14 16h1" />
    </svg>
  );
}
function ArrowRightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

const FEATURED_SHORTCUTS: FeaturedShortcut[] = [
  {
    key: "student",
    tab: "PG",
    label: "Student Accommodation",
    icon: CapIcon,
    badge: "Live now",
    desc: "Verified PGs & hostels near every coaching hub in Kota.",
    cta: "Explore hostels & PGs",
    gradient: "linear-gradient(155deg, #0F766E 0%, #0A4A45 100%)",
  },
  {
    key: "buy",
    tab: "sale",
    label: "Buy a Property",
    icon: HomeIcon,
    badge: "Live now",
    desc: "Verified houses, flats & plots — direct from owners.",
    cta: "Explore properties",
    gradient: "linear-gradient(205deg, #115E59 0%, #0B3B37 100%)",
  },
];

const COMING_SOON_SHORTCUTS: ShortcutBase[] = [
  { key: "family", tab: "rent", presetTenantPref: "Family", label: "Family Rentals", icon: FamilyIcon },
  { key: "professional", tab: "rent", presetTenantPref: "Working Professional", label: "Working Professionals", icon: BriefcaseIcon },
  { key: "commercial", tab: "Shop", label: "Commercial", icon: BuildingIcon },
];

// Solid-gradient featured card for a live category (Student Accommodation,
// Buy). Deliberately opaque, no backdrop-filter — the hero's glass search
// card above is the only glass material on the page.
function FeaturedCard({ shortcut, onClick }: { shortcut: FeaturedShortcut; onClick: () => void }) {
  const Icon = shortcut.icon;
  return (
    <button className="fCard" style={{ background: shortcut.gradient }} onClick={onClick}>
      <span className="fCardTexture" aria-hidden="true" />
      <span className="fCardBody">
        <span className="fCardBadge">{shortcut.badge}</span>
        <Icon className="fCardIcon" />
        <span className="fCardTitle">{shortcut.label}</span>
        <span className="fCardDesc">{shortcut.desc}</span>
        <span className="fCardCta">
          {shortcut.cta}
          <ArrowRightIcon className="fCardCtaArrow" />
        </span>
      </span>
    </button>
  );
}

// Inactive roadmap chip — not a link, just a "this is coming" signal. Same
// ShortcutBase shape as FeaturedCard's data so promoting one to a full
// featured card later is a data move, not a rebuild of this component.
function ComingSoonChip({ shortcut }: { shortcut: ShortcutBase }) {
  const Icon = shortcut.icon;
  return (
    <span className="soonChip">
      <Icon className="soonChipIcon" />
      {shortcut.label}
    </span>
  );
}

// Auto-rotating photo strip for a listing card — images only, never the
// property's videos. Manual arrow/dot taps stop propagation so they don't
// also trigger the card's own onClick (navigate to the detail page).
const CARD_PHOTO_INTERVAL = 3500;

function CardPhotos({ gallery, title }: { gallery: string[]; title: string }) {
  const [idx, setIdx] = useState(0);
  const [tick, setTick] = useState(0);
  const n = gallery.length;

  useEffect(() => {
    if (n <= 1) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % n), CARD_PHOTO_INTERVAL);
    return () => clearInterval(t);
  }, [n, tick]);

  function nudge(delta: number, e: MouseEvent) {
    e.stopPropagation();
    setIdx((i) => (i + delta + n) % n);
    setTick((t) => t + 1);
  }

  return (
    <>
      <img src={gallery[idx]} loading="lazy" alt={title} />
      {n > 1 && (
        <>
          <button className="phNav phPrev" onClick={(e) => nudge(-1, e)} aria-label="Previous photo">‹</button>
          <button className="phNav phNext" onClick={(e) => nudge(1, e)} aria-label="Next photo">›</button>
          <div className="phDots">
            {gallery.map((_, i) => (
              <span
                key={i}
                className={"phDot" + (i === idx ? " on" : "")}
                onClick={(e) => {
                  e.stopPropagation();
                  setIdx(i);
                  setTick((t) => t + 1);
                }}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function SiteClient({ properties, dealers, areas, localities = [] }: Props) {
  const router = useRouter();
  /* ---------------- state ---------------- */
  const [mobOpen, setMobOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("sale");

  // hero search selects (inputs) vs applied filters used by the list
  const [searchLoc, setSearchLoc] = useState("");
  const [searchType, setSearchType] = useState("");
  const [searchBud, setSearchBud] = useState("");
  const [appliedLoc, setAppliedLoc] = useState("");
  const [appliedType, setAppliedType] = useState("");
  const [appliedBud, setAppliedBud] = useState(""); // encoded: "8000" (under), "18000+" (above), "8000-12000" (range)

  // per-tab extra hero search fields — Rent's Configuration, PG's For/Sharing,
  // Commercial's Listing type. Same search*/applied* pairing as the fields
  // above; only Rent Configuration (Flat/House, via bhk) and PG For (via
  // genderPreference) have real backing data today. PG Sharing and Rent
  // Configuration-for-Room have no matching field on the homepage's
  // lightweight Property type (property_units-level data isn't fetched here)
  // — both render fully but are a UI-only no-op filter until that data
  // exists; flagged, not silently guessed at.
  const [searchConfig, setSearchConfig] = useState("");
  const [searchFor, setSearchFor] = useState("");
  const [searchSharing, setSearchSharing] = useState("");
  const [searchListingType, setSearchListingType] = useState("");
  // Rent's "Available For" — also the field the homepage's curated entry
  // points (Family Rentals, etc) pre-set via goShortcut(). Untagged listings
  // (tenantPreference null/empty) are always shown regardless of this filter
  // — see the list useMemo below — so existing inventory never vanishes the
  // moment this filter ships.
  const [searchTenantPref, setSearchTenantPref] = useState("");
  const [appliedConfig, setAppliedConfig] = useState("");
  const [appliedFor, setAppliedFor] = useState("");
  const [appliedSharing, setAppliedSharing] = useState("");
  const [appliedListingType, setAppliedListingType] = useState("");
  const [appliedTenantPref, setAppliedTenantPref] = useState("");

  // listing filters
  const [fBhk, setFBhk] = useState("");
  const [fFurn, setFFurn] = useState("");
  const [fSort, setFSort] = useState("rel");
  const [cVer, setCVer] = useState(false);
  const [cCoach, setCCoach] = useState(false);
  const [shown, setShown] = useState(6);

  // modals
  const [modalProp, setModalProp] = useState<Property | null>(null);
  const [leadCtx, setLeadCtx] = useState<GateCtx | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);

  // header login state — who's viewing, so the nav can show
  // "Login / Sign up" vs "My Account" instead of always one or the other
  const [studentAuth, setStudentAuth] = useState<{ loggedIn: boolean; name: string | null } | null>(null);
  useEffect(() => {
    fetch("/api/student/session")
      .then((r) => (r.ok ? r.json() : { loggedIn: false }))
      .then((d) => setStudentAuth({ loggedIn: Boolean(d.loggedIn), name: d.name ?? null }))
      .catch(() => setStudentAuth({ loggedIn: false, name: null }));
  }, []);

  // gateway data
  const [unlock, setUnlock] = useState<Set<number>>(new Set());
  const [unlockRef, setUnlockRef] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // lead gateway — step 1 fields
  const [ldName, setLdName] = useState("");
  const [ldPhone, setLdPhone] = useState("");
  const [ldMoveIn, setLdMoveIn] = useState("");
  const [ldOccupants, setLdOccupants] = useState("1");
  // lead gateway — step 2 OTP
  const [gatewayStep, setGatewayStep] = useState<"form" | "otp">("form");
  const [ldOtp, setLdOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  // buyer-commission consent — sale listings only
  const [consentChecked, setConsentChecked] = useState(false);
  // post-OTP reveal: propId → dealer phone (session only — never persisted)
  const [revealPhones, setRevealPhones] = useState<Record<number, string>>({});
  const resendTimerRef = useRef<ReturnType<typeof setInterval>>();

  // footer enquiry fields
  const [fName, setFName] = useState("");
  const [fPhone, setFPhone] = useState("");
  const [fIntent, setFIntent] = useState("I want to Buy");
  const [fMsg, setFMsg] = useState("");

  // chatbot
  const [chatOpen, setChatOpen] = useState(false);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [qreplies, setQreplies] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const chatStarted = useRef(false);
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const chatHistory = useRef<{ role: "user" | "assistant"; content: string }[]>([]);

  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  /* ---------------- effects ---------------- */
  useEffect(() => {
    try {
      setUnlock(new Set(JSON.parse(localStorage.getItem("kp_unlock") || "[]")));
    } catch {}
  }, []);
  // Restore the active tab from the URL on mount (see tab->URL sync effect
  // below) so browser back-navigation from a property page returns to the
  // same tab instead of resetting to the default "Buy" view.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && (TABS as string[]).includes(t)) setTab(t as Tab);
  }, []);
  // Keep the URL in sync with the active tab (replaceState only — no extra
  // history entry, no Next.js data refetch) so it survives browser back/forward.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (tab === "sale") params.delete("tab");
    else params.set("tab", tab);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `/?${qs}` : "/");
  }, [tab]);
  useEffect(() => setShown(6), [tab, appliedLoc, appliedType, appliedBud, fBhk, fFurn, fSort, cVer, cCoach]);
  useEffect(() => {
    setSearchBud("");
    setSearchType("");
    setSearchConfig("");
    setSearchFor("");
    setSearchSharing("");
    setSearchListingType("");
    // searchTenantPref is deliberately NOT reset here — like searchLoc, its
    // option list doesn't depend on which tab is active (unlike searchConfig,
    // which depends on Rent's own searchType), and goShortcut() needs to set
    // tab + this together in one call without this effect racing it back to
    // empty on the next render.
  }, [tab]);
  // Rent's Configuration options depend on Property type — if the type
  // changes to one whose option list no longer contains the current
  // selection, reset it back to the placeholder instead of leaving a
  // now-invalid value selected.
  useEffect(() => {
    if (tab !== "rent") return;
    const opts = RENT_CONFIG_OPTIONS[searchType] ?? [];
    if (searchConfig && !opts.some(([v]) => v === searchConfig)) setSearchConfig("");
  }, [tab, searchType, searchConfig]);
  useEffect(() => {
    if (chatBodyRef.current) chatBodyRef.current.scrollTop = chatBodyRef.current.scrollHeight;
  }, [msgs]);

  /* ---------------- helpers ---------------- */
  function showToast(m: string) {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2000);
  }
  function scrollToId(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  }
  // Budget option values encode how they filter: a plain number means
  // "under X" (price <= X), a trailing "+" means "X or above" (price >= X),
  // and "min-max" means an inclusive range — parsed once in the list filter
  // below rather than duplicated per tab.
  function budgetOptions(): [string, string][] {
    if (tab === "rent") {
      return [
        ["", "Any budget"],
        ["8000", "Under ₹8k"],
        ["12000", "Under ₹12k"],
        ["18000", "Under ₹18k"],
        ["18000+", "₹18k+"],
      ];
    }
    if (tab === "PG") {
      return [
        ["", "Any Budget"],
        ["8000", "Under ₹8,000"],
        ["8000-12000", "₹8,000–₹12,000"],
        ["12000-18000", "₹12,000–₹18,000"],
        ["18000+", "Above ₹18,000"],
      ];
    }
    // Buy ("sale") — Commercial's budget is handled separately via
    // COMMERCIAL_BUDGET_OPTIONS, keyed by Listing type, not through here.
    return [
      ["", "Any budget"],
      ["1000000", "Under ₹10L"],
      ["2000000", "Under ₹20L"],
      ["3500000", "Under ₹35L"],
      ["5000000", "Under ₹50L"],
      ["10000000", "Under ₹1Cr"],
      ["10000000+", "₹1Cr+"],
    ];
  }
  /* ---------------- list ---------------- */
  const list = useMemo(() => {
    let l = properties.slice();
    if (tab === "sale") l = l.filter((p) => p.type === "sale");
    else if (tab === "rent") l = l.filter((p) => p.type === "rent");
    // "PG" tab key is kept internally (search-param/URL compatibility) but
    // is now Hostel-only — PG moved under Rent as its own ptype ("Room",
    // with its own SEO pages at /near/[hub]/room, /kota/[slug]/room).
    // Room listings are still findable via the Rent tab's generic filters,
    // since Hostel/Room listings already have type: "rent".
    else if (tab === "PG") l = l.filter((p) => p.ptype === "Hostel");
    // Commercial ("Shop") covers all commercial ptypes; Listing type below
    // narrows to rent vs sale within that set.
    else if (tab === "Shop") l = l.filter((p) => COMMERCIAL_PTYPES.includes(p.ptype));
    // New Projects has no listings/data model yet — placeholder tab only.
    else if (tab === "newProjects") l = [];
    if (appliedLoc) l = l.filter((p) => p.loc === appliedLoc);
    // Buy's "Commercial" Property-type option is an umbrella over all
    // commercial ptypes (Shop/Office/Showroom/Warehouse-Godown), not a
    // literal ptype value — matches the same set the Commercial tab uses.
    if (appliedType === "Commercial") l = l.filter((p) => COMMERCIAL_PTYPES.includes(p.ptype));
    else if (appliedType) l = l.filter((p) => p.ptype === appliedType);
    if (appliedBud) l = l.filter((p) => matchesBudget(p.price, appliedBud));
    if (tab === "Shop" && appliedListingType) {
      const wantType = appliedListingType === "Rent" ? "rent" : "sale";
      l = l.filter((p) => p.type === wantType);
    }
    if (tab === "PG" && appliedFor) l = l.filter((p) => appliedFor === "co-ed" ? true : p.genderPreference === appliedFor);
    // Rent Configuration: real filter for Flat/House (bhk-backed). Room has
    // no matching field on this list's Property type — see the state-decl
    // comment — so it's intentionally not filtered here, not a bug.
    if (tab === "rent" && appliedConfig && (appliedType === "Flat" || appliedType === "House")) {
      l = l.filter((p) => (appliedConfig === "4" ? p.bhk >= 4 : p.bhk === +appliedConfig));
    }
    // Untagged listings (no tenantPreference set yet) stay visible under
    // every "Available For" value — an owner not having tagged their
    // listing yet should never make it silently disappear from a filter.
    if (tab === "rent" && appliedTenantPref) {
      l = l.filter((p) => !p.tenantPreference || p.tenantPreference.length === 0 || p.tenantPreference.includes(appliedTenantPref));
    }
    if (fBhk) l = l.filter((p) => (fBhk === "4" ? p.bhk >= 4 : p.bhk === +fBhk));
    if (fFurn) l = l.filter((p) => p.furnish === fFurn);
    if (cVer) l = l.filter((p) => p.verified);
    if (cCoach) l = l.filter((p) => p.coaching);
    if (fSort === "lo") l.sort((a, b) => a.price - b.price);
    if (fSort === "hi") l.sort((a, b) => b.price - a.price);
    if (fSort === "new") l.sort((a, b) => a.postedDays - b.postedDays);
    return l;
  }, [properties, tab, appliedLoc, appliedType, appliedBud, appliedListingType, appliedFor, appliedConfig, appliedTenantPref, fBhk, fFurn, fSort, cVer, cCoach]);

  const ctx = (tab === "sale" ? "For sale" : tab === "rent" ? "For rent" : tab === "newProjects" ? "New Projects" : tab) + (appliedLoc ? " in " + appliedLoc : " in Kota") + " —";
  const rem = list.length - shown;

  function applySearch() {
    setAppliedLoc(searchLoc);
    setAppliedType(searchType);
    setAppliedBud(searchBud);
    setAppliedConfig(searchConfig);
    setAppliedFor(searchFor);
    setAppliedSharing(searchSharing);
    setAppliedListingType(searchListingType);
    setAppliedTenantPref(searchTenantPref);
    scrollToId("listings");
  }
  function goArea(name: string) {
    setTab("sale");
    setAppliedLoc(name);
    setSearchLoc(name);
    scrollToId("listings");
  }
  function goShortcut(s: ShortcutBase) {
    setTab(s.tab);
    if (s.presetTenantPref) {
      setSearchTenantPref(s.presetTenantPref);
      setAppliedTenantPref(s.presetTenantPref);
    }
    scrollToId("listings");
  }

  /* ---------------- gateway ---------------- */
  function persistUnlock(next: Set<number>) {
    try { localStorage.setItem("kp_unlock", JSON.stringify([...next])); } catch {}
  }
  function openLead(ctx2: GateCtx) {
    setLeadCtx(ctx2);
    setLdName(""); setLdPhone(""); setLdMoveIn(""); setLdOccupants("1");
    setGatewayStep("form"); setLdOtp(""); setOtpError("");
    setOtpAttempts(0); setResendCooldown(0); setConsentChecked(false);
    clearInterval(resendTimerRef.current);
    // Verified-device prefill: if this browser OTP-verified in the last 30
    // days (httpOnly cookie), pre-fill name+phone so the reveal is one tap.
    fetch("/api/leads/verified")
      .then((r) => r.json())
      .then((d) => {
        if (d?.verified) {
          if (d.name) setLdName(String(d.name));
          if (d.phone) setLdPhone(String(d.phone));
        }
      })
      .catch(() => {});
  }
  /* Concierge handoff — replaces openLead as the primary "get contact"
     action. openLead/the OTP-reveal modal below is left in place but
     unreached from these two buttons; that flow is superseded, not
     deleted. Session-gated: an anonymous visitor is sent to /account to
     log in, with the intent stashed so /account can resume it straight
     into WhatsApp after login. */
  async function startConcierge(propId: number | null, sourceUrl: string) {
    const res = await fetch("/api/concierge/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId: propId, sourceUrl }),
    });
    if (res.status === 401) {
      try {
        sessionStorage.setItem("p100_pending_concierge", JSON.stringify({ propertyId: propId, sourceUrl }));
      } catch {}
      window.location.href = "/account?next=" + encodeURIComponent(sourceUrl);
      return;
    }
    const data = await res.json();
    if (data.waLink) window.location.href = data.waLink;
  }

  function startResendCooldown() {
    setResendCooldown(60);
    resendTimerRef.current = setInterval(() => {
      setResendCooldown((c) => {
        if (c <= 1) { clearInterval(resendTimerRef.current); return 0; }
        return c - 1;
      });
    }, 1000);
  }
  /* Shared success handling for both the verified path and the OTP path.
     billing === "pending": owner's wallet couldn't cover the lead — contact
     is withheld, customer gets a "will contact you" promise instead. */
  function handleLeadSuccess(data: { ref: string; dealerPhone?: string | null; billing?: string }) {
    if (!leadCtx) return;
    const ref: string = data.ref;
    const dealerPhone: string | null = data.dealerPhone ?? null;
    const pending = data.billing === "pending";
    if (!pending && leadCtx.propId != null) {
      const next = new Set(unlock); next.add(leadCtx.propId);
      setUnlock(next); persistUnlock(next);
      setUnlockRef((m) => ({ ...m, [leadCtx.propId as number]: ref }));
      if (dealerPhone) setRevealPhones((m) => ({ ...m, [leadCtx.propId as number]: dealerPhone }));
    }
    const wasDealer = leadCtx.kind === "dealer";
    const dealerCtx = leadCtx;
    setLeadCtx(null); setGatewayStep("form");
    if (pending) {
      showToast("Request sent ✓ Ref " + ref + " — owner will contact you soon");
    } else {
      showToast("Contact unlocked ✓ Ref " + ref);
      if (wasDealer) {
        setModalProp(null);
        setDealerReveal({ ref, name: dealerCtx.dealerName || "", phone: dealerPhone || "" });
      }
    }
  }
  // One-round-trip path for verified devices; falls back to OTP when the
  // server says the cookie is missing/stale/for a different number.
  async function submitContact() {
    if (!leadCtx || submitting) return;
    if (ldName.trim().length < 2) return showToast("Please enter your name");
    const phone = ldPhone.replace(/\D/g, "");
    if (phone.length !== 10) return showToast("Enter a valid 10-digit phone number");
    setSubmitting(true);
    try {
      const res = await fetch("/api/leads/verified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: ldName.trim(),
          phone,
          propId: leadCtx.propId ?? null,
          dealerId: leadCtx.dealerId ?? null,
          moveInDate: ldMoveIn || null,
          occupants: parseInt(ldOccupants) || 1,
          consentedToCommission: leadCtx.propType === "sale" ? consentChecked : null,
        }),
      });
      if (res.status === 401) {
        setSubmitting(false);
        await sendOtp();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      handleLeadSuccess(data);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }
  // Sends the OTP over WhatsApp and moves to the verify step. Also reused as
  // the "Resend OTP" handler (called while gatewayStep is already "otp") —
  // resetting otpAttempts here is correct in that case too, since a fresh
  // send creates a fresh otp_verifications row server-side with its own
  // 3-attempt budget.
  async function sendOtp() {
    if (!leadCtx || submitting) return;
    if (ldName.trim().length < 2) return showToast("Please enter your name");
    const phone = ldPhone.replace(/\D/g, "");
    if (phone.length !== 10) return showToast("Enter a valid 10-digit phone number");
    setSubmitting(true);
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setGatewayStep("otp");
      setLdOtp(""); setOtpError(""); setOtpAttempts(0);
      startResendCooldown();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }
  async function submitLead() {
    if (!leadCtx || submitting) return;
    const otp = ldOtp.replace(/\D/g, "");
    if (otp.length !== 6) { setOtpError("Enter the 6-digit OTP"); return; }
    setOtpError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: ldPhone.replace(/\D/g, ""),
          token: otp,
          name: ldName.trim(),
          propId: leadCtx.propId ?? null,
          dealerId: leadCtx.dealerId ?? null,
          moveInDate: ldMoveIn || null,
          occupants: parseInt(ldOccupants) || 1,
          consentedToCommission: leadCtx.propType === "sale" ? consentChecked : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpAttempts((n) => n + 1);
        setOtpError(data.error || "Invalid OTP. Please try again.");
        return;
      }
      handleLeadSuccess(data);
    } catch (err) {
      setOtpError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }
  const [dealerReveal, setDealerReveal] = useState<{ ref: string; name: string; phone: string } | null>(null);
  function dealerLead(name: string, id?: number) {
    openLead({ kind: "dealer", dealerName: name, dealerId: id, title: "(dealer enquiry)" });
  }

  async function footerEnquiry(e: React.FormEvent) {
    e.preventDefault();
    const name = fName.trim(); const phone = fPhone.replace(/\D/g, "");
    if (name.length < 2 || phone.length < 10) return showToast("Please enter name and a valid phone");
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, intent: fIntent, prop: "General enquiry", dealer: "—", price: 0, msg: fMsg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setFName(""); setFPhone(""); setFIntent("I want to Buy"); setFMsg("");
      showToast("Thanks! Ref " + data.ref + " — we will call you back ✓");
    } catch (err) {
      showToast((err as Error).message);
    }
  }

  /* ---------------- chatbot ---------------- */
  function toggleChat() {
    const open = !chatOpen; setChatOpen(open);
    if (open && !chatStarted.current) {
      chatStarted.current = true;
      chatHistory.current = [];
      setMsgs([{ who: "bot", text: "Hi! 👋 I'm your Kota property assistant. Tell me what you're looking for and I'll find it.\n\nआप हिंदी में भी पूछ सकते हैं! 😊" }]);
      setQreplies(["🏠 Homes to buy", "🔑 Homes for rent", "🎓 Near coaching", "📞 Talk to a partner"]);
    }
  }
  function pushMsg(m: ChatMsg) { setMsgs((prev) => [...prev, m]); }

  function handleChat(text: string) {
    if (!text || chatLoading) return;
    pushMsg({ who: "me", text });
    setQreplies([]);

    if (/^(start over|reset|शुरू करें|restart)/i.test(text)) {
      chatHistory.current = [];
      setMsgs([{ who: "bot", text: "Let's start again 🙂 What are you looking for?" }]);
      setQreplies(["🏠 Homes to buy", "🔑 Homes for rent", "🎓 Near coaching", "📞 Talk to a partner"]);
      return;
    }

    // Add user message to history
    chatHistory.current = [...chatHistory.current, { role: "user", content: text }];
    setChatLoading(true);

    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chatHistory.current }),
    })
      .then((r) => r.json())
      .then((data: { text?: string; showCards?: boolean; filter?: { type?: string; loc?: string; bhk?: number; ptype?: string; coaching?: boolean }; quickReplies?: string[] }) => {
        const botText = data.text ?? "Sorry, I couldn't understand that. Please try again.";

        // Add assistant response to history
        chatHistory.current = [...chatHistory.current, { role: "assistant", content: botText }];

        // Show text bubble
        pushMsg({ who: "bot", text: botText });

        // Optionally show property cards based on filter
        if (data.showCards) {
          let l = properties.slice();
          const f = data.filter ?? {};
          if (f.type === "rent" || f.type === "sale") l = l.filter((p) => p.type === f.type);
          if (f.loc) {
            const locLower = f.loc.toLowerCase();
            l = l.filter((p) => p.loc.toLowerCase().includes(locLower));
          }
          if (f.bhk) {
            const b = f.bhk;
            l = l.filter((p) => (b >= 4 ? p.bhk >= 4 : p.bhk === b));
          }
          if (f.ptype) {
            const pt = f.ptype.toLowerCase();
            l = l.filter((p) => p.ptype?.toLowerCase() === pt || p.ptype?.toLowerCase().includes(pt));
          }
          if (f.coaching) l = l.filter((p) => p.coaching);

          if (!l.length) l = properties.filter((p) => p.verified).slice(0, 3);
          pushMsg({ who: "bot", cards: l.slice(0, 3) });
        }

        // Set quick replies
        if (data.quickReplies?.length) {
          setQreplies(data.quickReplies);
        } else {
          setQreplies(["Show more options", "📞 Talk to a partner", "🔁 Start over"]);
        }
      })
      .catch(() => {
        pushMsg({ who: "bot", text: "Something went wrong. Please try again." });
        setQreplies(["🔁 Start over"]);
      })
      .finally(() => setChatLoading(false));
  }

  /* ---------------- derived display ---------------- */
  const areaCount = (name: string) => properties.filter((p) => p.loc === name).length;
  const dealerCount = (name: string) => properties.filter((p) => p.dealer.name === name).length;

  // Area image lookup — areas table has the photos, localities have status/sort
  const areaImageMap = useMemo(
    () => Object.fromEntries(areas.map((a) => [a.name, a.img])),
    [areas]
  );

  // Sorted localities: live first (by sort_order), then coming_soon (by sort_order)
  const sortedLocalities = useMemo(
    () =>
      [...localities].sort((a, b) => {
        if (a.status !== b.status) return a.status === "live" ? -1 : 1;
        return (a.sort_order ?? 999) - (b.sort_order ?? 999);
      }),
    [localities]
  );

  /* ===================================================================== */
  return (
    <>
      {/* HEADER */}
      <header className="hd"><div className="wrap in">
        <div className="logo">
          <img src="/prop100-logo.png" alt="Prop100 — Rent, Buy, Sell" style={{ height: 38, width: "auto", display: "block" }} />
        </div>
        <nav>
          <a href="#listings" onClick={() => setTab("sale")}>Buy</a>
          <a href="#listings" onClick={() => setTab("rent")}>Rent</a>
          <a href="#areas">Areas</a>
          <a href="#dealers">Partners</a>
          <a href="#why">Why Us</a>
          <a href="#about">About</a>
          <a href="#contact">Contact</a>
          <a href="/account">{studentAuth?.loggedIn ? `👤 ${studentAuth.name || "My Account"}` : "Login / Sign up"}</a>
          <a href="/dealer/login">Partner Login</a>
        </nav>
        <div className="sp" />
        {/* next/link (not router.push) so this route is prefetched as soon as
            the header is on screen — the click just swaps in already-fetched
            code/data instead of round-tripping to the server first. */}
        <Link href="/dealer/post" className="post" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          + Post Property
          <span
            style={{
              background: "var(--color-success)", color: "#fff", fontSize: 9.5, fontWeight: 800,
              letterSpacing: ".04em", padding: "2px 6px", borderRadius: 999, lineHeight: 1,
            }}
          >
            FREE
          </span>
        </Link>
        <button className="ham" onClick={() => setMobOpen((v) => !v)}>☰</button>
      </div></header>
      <div className={"mob" + (mobOpen ? " show" : "")} onClick={() => setMobOpen(false)}>
        <a href="#listings" onClick={() => setTab("sale")}>Buy</a>
        <a href="#listings" onClick={() => setTab("rent")}>Rent</a>
        <a href="#areas">Explore Areas</a>
        <a href="#dealers">Our Partners</a>
        <a href="#why">Why Choose Us</a>
        <a href="#process">How It Works</a>
        <a href="#about">About Us</a>
        <a href="#contact">Contact / Enquiry</a>
        <a href="/account">{studentAuth?.loggedIn ? `👤 ${studentAuth.name || "My Account"}` : "Login / Sign up"}</a>
        <a href="/dealer/login">Partner Login</a>
      </div>

      {/* HERO + SEARCH */}
      <div className="hero" id="home" style={{ position: "relative", overflow: "hidden" }}>
        {/* Decorative background layer — faint dot-grid + a mix of
            Rajasthani heritage silhouettes (domes/chhatris, evoking Kota's
            actual architecture) and modern tower outlines, plus a couple
            of map-pin marks. Pure inline SVG/CSS (no image requests, no
            new library) so it costs nothing on a slow connection; kept
            scoped to this component instead of touching globals.css.
            The buildings are hidden below 680px: on a narrow phone the
            search card is nearly full-width, so a side-anchored building
            tall enough to read as a building renders WIDER than the
            viewport itself — almost entirely hidden behind the card,
            leaving only tiny cut-off slivers peeking out (confirmed via
            screenshot — this is what looked "weird"). Above 680px there's
            real margin beside the card for them to read as intended. */}
        <style>{`
          @media (max-width: 679px) {
            .heroBuildingSvg { display: none; }
          }
        `}</style>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundImage: "radial-gradient(rgba(255,255,255,.12) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
        />
        <svg
          aria-hidden="true"
          className="heroBuildingSvg"
          style={{ position: "absolute", left: -10, bottom: -6, height: "88%", opacity: 0.55 }}
          viewBox="0 0 160 150"
          fill="none"
        >
          {/* heritage dome / chhatri */}
          <path d="M14 150V88H70V150" stroke="rgba(255,255,255,.22)" strokeWidth="1.4" />
          <path d="M14 88C14 60 30 40 42 40C54 40 70 60 70 88" stroke="rgba(255,255,255,.22)" strokeWidth="1.4" />
          <circle cx="42" cy="34" r="3.5" stroke="rgba(255,255,255,.22)" strokeWidth="1.4" />
          <line x1="42" y1="37" x2="42" y2="40" stroke="rgba(255,255,255,.22)" strokeWidth="1.4" />
          <path d="M26 150V110M58 150V110" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
          {/* small chhatri beside it */}
          <path d="M84 150V118H112V150" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
          <path d="M84 118C84 104 92 96 98 96C104 96 112 104 112 118" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
          <line x1="98" y1="90" x2="98" y2="96" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
        </svg>
        <svg
          aria-hidden="true"
          className="heroBuildingSvg"
          style={{ position: "absolute", right: -8, bottom: -6, height: "92%", opacity: 0.5 }}
          viewBox="0 0 150 170"
          fill="none"
        >
          {/* modern tower with a window grid */}
          <rect x="70" y="20" width="56" height="150" stroke="rgba(255,255,255,.2)" strokeWidth="1.4" />
          {Array.from({ length: 7 }).map((_, row) =>
            Array.from({ length: 3 }).map((_, col) => (
              <rect
                key={`${row}-${col}`}
                x={80 + col * 15}
                y={32 + row * 18}
                width="9"
                height="10"
                stroke="rgba(255,255,255,.15)"
                strokeWidth="1"
              />
            ))
          )}
          {/* shorter neighbour tower */}
          <rect x="20" y="70" width="40" height="100" stroke="rgba(255,255,255,.14)" strokeWidth="1.2" />
          <line x1="30" y1="90" x2="30" y2="160" stroke="rgba(255,255,255,.1)" strokeWidth="1" />
          <line x1="50" y1="90" x2="50" y2="160" stroke="rgba(255,255,255,.1)" strokeWidth="1" />
        </svg>
        {[
          { top: "18%", left: "9%", size: 20 },
          { top: "14%", right: "13%", size: 16 },
        ].map((p, i) => (
          <svg
            key={i}
            aria-hidden="true"
            style={{ position: "absolute", top: p.top, left: p.left, right: p.right, width: p.size, opacity: 0.4 }}
            viewBox="0 0 24 32"
            fill="none"
          >
            <path
              d="M12 2C6.5 2 2 6.5 2 12C2 20 12 30 12 30C12 30 22 20 22 12C22 6.5 17.5 2 12 2Z"
              stroke="#fff"
              strokeWidth="1.4"
            />
            <circle cx="12" cy="12" r="3" stroke="#fff" strokeWidth="1.4" />
          </svg>
        ))}

        <div className="wrap" style={{ position: "relative" }}>
        {/* Reuses the site's existing "live" animation pair (labelGlow +
            pl) already defined in globals.css for .compareLabelUs / .pulse
            — kept scoped here instead of touching the frozen stylesheet.
            Respects prefers-reduced-motion, same as the existing usages. */}
        <style>{`
          .heroTrustDot .ring{display:none}
          @media (prefers-reduced-motion: no-preference){
            .heroTrustBadge{animation:labelGlow 3s ease-in-out infinite}
            .heroTrustDot .ring{display:block;animation:pl 2.5s ease-out infinite}
          }
        `}</style>
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <span
            className="heroTrustBadge"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              background: "rgba(255,255,255,.15)",
              border: "1px solid rgba(255,255,255,.35)",
              color: "#fff",
              fontSize: 12.5,
              fontWeight: 700,
              padding: "6px 14px",
              borderRadius: 999,
            }}
          >
            <span className="heroTrustDot" style={{ position: "relative", width: 8, height: 8, flex: "0 0 auto" }}>
              <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "#4ade80" }} />
              <span className="ring" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #4ade80" }} />
            </span>
            Trusted by 100+ owners
          </span>
        </div>
        <h1>Find your home in Kota</h1>
        <p>Verified houses, flats, plots &amp; rentals — direct from trusted partners</p>
        <div className="sbox">
          <style>{`
            @keyframes navLabelFlip {
              0% { transform: translateY(0); }
              22.73% { transform: translateY(0); }
              50% { transform: translateY(-33.333%); }
              72.73% { transform: translateY(-33.333%); }
              100% { transform: translateY(-66.667%); }
            }
            .navLabelTrack {
              animation: navLabelFlip 2.2s cubic-bezier(0.65,0,0.35,1) infinite;
            }
            @media (prefers-reduced-motion: reduce) {
              .navLabelTrack { animation: none; }
            }
          `}</style>
          <div className="tabs">
            {TABS.map((tb) =>
              tb === "newProjects" ? (
                <button
                  key={tb}
                  className={tab === tb ? "on" : ""}
                  onClick={() => setTab(tb)}
                  aria-label="New Projects — Coming soon"
                >
                  <span style={{ display: "inline-block", height: "1.15em", lineHeight: "1.15em", overflow: "hidden", verticalAlign: "middle" }}>
                    <span
                      className="navLabelTrack"
                      aria-hidden="true"
                      style={{ display: "flex", flexDirection: "column" }}
                    >
                      <span style={{ height: "1.15em", lineHeight: "1.15em", whiteSpace: "nowrap" }}>New Projects</span>
                      <span style={{ height: "1.15em", lineHeight: "1.15em", whiteSpace: "nowrap" }}>Coming soon</span>
                      <span style={{ height: "1.15em", lineHeight: "1.15em", whiteSpace: "nowrap" }}>New Projects</span>
                    </span>
                  </span>
                </button>
              ) : (
                <button key={tb} className={tab === tb ? "on" : ""} onClick={() => setTab(tb)}>
                  {tb === "sale" ? "Buy" : tb === "rent" ? "Rent" : tb === "Shop" ? "Commercial" : "Hostel"}
                </button>
              )
            )}
          </div>
          {tab === "newProjects" ? (
            <div style={{ padding: "34px 20px", textAlign: "center", background: "linear-gradient(135deg,var(--color-primary),var(--color-primary-hover))" }}>
              <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, fontSize: 19, color: "#fff" }}>
                🏗️ New Projects — Coming soon
              </div>
              <p style={{ color: "rgba(255,255,255,.85)", fontSize: 13, marginTop: 10, marginBottom: 0 }}>
                We&apos;re building this out — check back soon for new project launches in Kota.
              </p>
            </div>
          ) : (
            <div className="sfields">
              <select value={searchLoc} onChange={(e) => setSearchLoc(e.target.value)}>
                <option value="">All localities in Kota</option>
                {sortedLocalities.length > 0
                  ? sortedLocalities.map((l) => (
                      <option key={l.slug} value={l.name}>
                        {l.name}{l.status === "coming_soon" ? " (Coming Soon)" : ""}
                      </option>
                    ))
                  : areas.map((a) => <option key={a.name}>{a.name}</option>)}
              </select>

              {tab === "sale" && (
                <select value={searchType} onChange={(e) => setSearchType(e.target.value)}>
                  <option value="">Any type</option>
                  <option value="Flat">Flat</option>
                  <option value="House">Independent house</option>
                  <option value="Plot">Plot</option>
                  <option value="Commercial">Commercial</option>
                </select>
              )}

              {tab === "rent" && (
                <>
                  <select value={searchType} onChange={(e) => setSearchType(e.target.value)}>
                    <option value="">Any type</option>
                    <option value="Room">Room</option>
                    <option value="Flat">Flat (Apartment)</option>
                    <option value="House">House (Villa)</option>
                  </select>
                  <select
                    value={searchConfig}
                    onChange={(e) => setSearchConfig(e.target.value)}
                    disabled={!searchType}
                  >
                    <option value="">{searchType ? "Select Configuration" : "Pick a type first"}</option>
                    {(RENT_CONFIG_OPTIONS[searchType] ?? []).map(([v, lbl]) => (
                      <option key={v} value={v}>{lbl}</option>
                    ))}
                  </select>
                  <select value={searchTenantPref} onChange={(e) => setSearchTenantPref(e.target.value)}>
                    <option value="">Available For: Any</option>
                    {TENANT_PREFERENCES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </>
              )}

              {tab === "PG" && (
                <>
                  <select value={searchFor} onChange={(e) => setSearchFor(e.target.value)}>
                    <option value="">For: Any</option>
                    <option value="boys">Boys</option>
                    <option value="girls">Girls</option>
                    <option value="co-ed">Co-ed</option>
                  </select>
                  <select value={searchSharing} onChange={(e) => setSearchSharing(e.target.value)}>
                    <option value="">Sharing: Any</option>
                    <option value="single">Single</option>
                    <option value="double">Double</option>
                    <option value="triple">Triple</option>
                    <option value="4+">4 sharing+</option>
                  </select>
                </>
              )}

              {tab === "Shop" && (
                <>
                  <select value={searchType} onChange={(e) => setSearchType(e.target.value)}>
                    <option value="">Any Type</option>
                    <option value="Shop">Shop</option>
                    <option value="Office">Office</option>
                    <option value="Showroom">Showroom</option>
                    <option value="Warehouse-Godown">Warehouse-Godown</option>
                  </select>
                  <select value={searchListingType} onChange={(e) => setSearchListingType(e.target.value)}>
                    <option value="">Listing type: Any</option>
                    <option value="Rent">Rent</option>
                    <option value="Sale">Sale</option>
                  </select>
                </>
              )}

              {tab === "Shop" ? (
                <select
                  value={searchBud}
                  onChange={(e) => setSearchBud(e.target.value)}
                  disabled={!searchListingType}
                >
                  {searchListingType
                    ? (COMMERCIAL_BUDGET_OPTIONS[searchListingType] ?? []).map(([v, lbl]) => (
                        <option key={lbl} value={v}>{lbl}</option>
                      ))
                    : <option value="">Select listing type first</option>}
                </select>
              ) : (
                <select value={searchBud} onChange={(e) => setSearchBud(e.target.value)}>
                  {budgetOptions().map(([v, lbl]) => <option key={lbl} value={v}>{lbl}</option>)}
                </select>
              )}

              <button className="go" onClick={applySearch}>🔍 Search</button>
            </div>
          )}
        </div>
        <div className="hstats">
          <span><b>{properties.length}</b> Properties</span>
          <span><b>{localities.length > 0 ? localities.length : areas.length}</b> Areas</span>
          {dealers.length > 0 && <span><b>{dealers.length}</b> Verified Partners</span>}
          <span><b>₹0</b> to Browse &amp; Contact</span>
        </div>
      </div></div>

      {/* HOMEPAGE SHORTCUTS — "who are you" entry points. Featured cards for
          the two categories with real supply today (Student Accommodation,
          Buy); everything else is an inactive "coming soon" chip until it
          has real inventory. See FEATURED_SHORTCUTS / COMING_SOON_SHORTCUTS
          and goShortcut() above — Family Rentals, once promoted, is still
          just the Rent tab with Available For=Family pre-applied, not a
          separate listings source. */}
      <section id="shortcuts"><div className="wrap">
        <style>{`
          .fCardGrid { display: grid; grid-template-columns: 1fr; gap: 16px; }
          @media (min-width: 680px) { .fCardGrid { grid-template-columns: 1fr 1fr; } }
          .fCard {
            display: block; width: 100%; position: relative; overflow: hidden; text-align: left;
            border-radius: var(--radius-lg); padding: 26px 24px; color: #fff; cursor: pointer;
            box-shadow: 0 10px 26px -10px rgba(6,40,36,.4);
            transition: transform var(--duration-base) var(--ease), box-shadow var(--duration-base) var(--ease);
          }
          @media (hover: hover) and (pointer: fine) {
            .fCard:hover { transform: translateY(-4px); box-shadow: 0 20px 38px -12px rgba(6,40,36,.55); }
          }
          @media (prefers-reduced-motion: reduce) { .fCard { transition: box-shadow var(--duration-base) var(--ease); } .fCard:hover { transform: none; } }
          .fCardTexture {
            position: absolute; inset: 0; pointer-events: none;
            background-image: radial-gradient(rgba(255,255,255,.5) 1px, transparent 1.5px);
            background-size: 15px 15px; opacity: .12;
            -webkit-mask-image: linear-gradient(155deg, #000 0%, transparent 65%);
            mask-image: linear-gradient(155deg, #000 0%, transparent 65%);
          }
          .fCardBody { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: flex-start; }
          .fCardBadge {
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 10.5px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase;
            background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.3);
            border-radius: var(--radius-full); padding: 4px 11px; margin-bottom: 18px;
          }
          .fCardIcon { width: 46px; height: 46px; margin-bottom: 16px; }
          .fCardTitle { font-size: 21px; font-weight: 800; letter-spacing: -0.2px; margin-bottom: 6px; }
          .fCardDesc { font-size: 14px; line-height: 1.55; color: rgba(255,255,255,.8); margin-bottom: 22px; max-width: 34ch; }
          .fCardCta {
            display: inline-flex; align-items: center; gap: 7px; background: #fff; color: #0A4A45;
            font-weight: 700; font-size: 13.5px; border-radius: var(--radius-full); padding: 10px 18px;
          }
          .fCardCtaArrow { width: 15px; height: 15px; }
          @media (max-width: 679px) {
            .fCard { padding-top: 18px; padding-bottom: 18px; }
            .fCardBadge { margin-bottom: 10px; }
            .fCardIcon { margin-bottom: 10px; }
            .fCardTitle { margin-bottom: 4px; }
            .fCardDesc { line-height: 1.4; margin-bottom: 12px; }
            .fCardCta { padding: 14px 18px; }
          }
          .soonStrip {
            margin-top: 16px; border: 1.5px dashed var(--color-border); border-radius: var(--radius-lg);
            background: var(--color-surface); padding: 16px 20px;
            display: flex; flex-wrap: wrap; align-items: center; gap: 12px;
          }
          .soonLabel {
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
            color: var(--color-muted); flex: 0 0 auto;
          }
          .soonChips { display: flex; flex-wrap: wrap; gap: 8px; flex: 1; }
          .soonChip {
            display: inline-flex; align-items: center; gap: 6px; background: #F0FDFA;
            border: 1px solid var(--color-primary-light); color: var(--color-heading);
            font-size: 13px; font-weight: 600; border-radius: var(--radius-full); padding: 7px 13px;
            cursor: default;
          }
          .soonChipIcon { width: 15px; height: 15px; color: var(--color-primary); flex: 0 0 auto; }
          .fitHl { position: relative; display: inline-block; }
          .fitHl::before {
            content: ""; position: absolute; z-index: -1;
            top: -0.1em; bottom: -0.1em; left: -0.15em; right: -0.15em;
            background: rgba(252, 211, 77, .55); border-radius: 6px;
            transform: scaleX(0); transform-origin: left;
            animation: fitHlSweep 4.2s ease-in-out infinite;
          }
          @keyframes fitHlSweep {
            0%   { transform: scaleX(0); transform-origin: left; }
            12%  { transform: scaleX(1); transform-origin: left; }
            60%  { transform: scaleX(1); transform-origin: left; }
            60.01%  { transform: scaleX(1); transform-origin: right; }
            72%  { transform: scaleX(0); transform-origin: right; }
            100% { transform: scaleX(0); transform-origin: right; }
          }
          @media (prefers-reduced-motion: reduce) {
            .fitHl::before { animation: none; transform: scaleX(1); }
          }
        `}</style>
        <h2 className="sec"><span className="fitHl">Find what fits you</span></h2>
        <p className="sub">Curated shortcuts into the same verified listings — pick who you are</p>
        <div className="fCardGrid">
          {FEATURED_SHORTCUTS.map((s) => (
            <FeaturedCard key={s.key} shortcut={s} onClick={() => goShortcut(s)} />
          ))}
        </div>
        <div className="soonStrip">
          <span className="soonLabel">Coming soon</span>
          <div className="soonChips">
            {COMING_SOON_SHORTCUTS.map((s) => (
              <ComingSoonChip key={s.key} shortcut={s} />
            ))}
          </div>
        </div>
      </div></section>

      {/* EXPLORE AREAS */}
      <section id="areas"><div className="wrap">
        <h2 className="sec">Explore Kota area-wise</h2>
        <p className="sub">Tap an area to see all homes available there</p>
        <div className="areagrid">
          {(sortedLocalities.length > 0 ? sortedLocalities : areas.map((a) => ({ name: a.name, slug: a.name, status: "live" as const, sort_order: 0, id: a.name, parent_id: null, level: "locality" as const, latitude: null, longitude: null, aliases: [], created_at: "" }))).slice(0, 8).map((l) => {
            const isComingSoon = l.status === "coming_soon";
            const img = areaImageMap[l.name] ?? "";
            const crop = AREA_PHOTO_CROP[l.name];
            return (
              <div
                className="areacard"
                key={l.slug ?? l.name}
                onClick={() => sortedLocalities.length > 0 ? router.push(`/kota/${l.slug}`) : goArea(l.name)}
                style={isComingSoon ? { opacity: 0.55, filter: "grayscale(60%)", cursor: "pointer" } : {}}
              >
                {img && crop
                  ? (
                    <img
                      src={img}
                      loading="lazy"
                      alt={l.name}
                      style={{
                        transformOrigin: `${crop.originX} ${crop.originY}`,
                        transform: `scale(${crop.scale})`,
                      }}
                    />
                  )
                  : (
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        background: "linear-gradient(135deg,var(--color-primary),var(--color-primary-hover))",
                      }}
                    />
                  )}
                <div className="ov">
                  <b style={isComingSoon ? { fontStyle: "italic", color: "#f59e0b" } : {}}>{l.name}</b>
                  <span>{isComingSoon ? "Coming soon" : `${areaCount(l.name)} homes`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div></section>

      {/* LISTINGS */}
      <section id="listings" style={{ paddingTop: 10 }}><div className="wrap">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 4 }}>
          <div>
            <h2 className="sec" style={{ marginBottom: 2 }}>Properties in Kota</h2>
            <p className="sub" style={{ marginBottom: 0 }}>Filter and find what fits you</p>
          </div>
          <a href="/map" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 16px", background: "#1a2332", color: "#fff", borderRadius: 8, fontSize: 13, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>🗺️ Map View</a>
        </div>
        <div className="fbar"><div className="fchips">
          <div className="fchip"><select value={fBhk} onChange={(e) => setFBhk(e.target.value)}>
            <option value="">BHK: Any</option><option value="1">1 BHK</option><option value="2">2 BHK</option><option value="3">3 BHK</option><option value="4">4+ BHK</option>
          </select></div>
          <div className="fchip"><select value={fFurn} onChange={(e) => setFFurn(e.target.value)}>
            <option value="">Furnishing: Any</option><option>Fully furnished</option><option>Semi-furnished</option><option>Unfurnished</option>
          </select></div>
          <div className="fchip"><select value={fSort} onChange={(e) => setFSort(e.target.value)}>
            <option value="rel">Sort: Relevance</option><option value="lo">Price: Low–High</option><option value="hi">Price: High–Low</option><option value="new">Newest</option>
          </select></div>
          <button className={"fchip" + (cVer ? " on" : "")} onClick={() => setCVer((v) => !v)}>✓ Verified</button>
          <button className={"fchip" + (cCoach ? " on" : "")} onClick={() => setCCoach((v) => !v)}>🎓 Near coaching</button>
          <a href="/nearby" className="fchip" style={{ textDecoration: "none" }}>📍 Near me</a>
        </div></div>
        <div className="rcount"><span>{ctx}</span> <b>{list.length}</b> properties</div>
        <div className="list">
          {list.slice(0, shown).map((p) => {
            const goDetail = p.slug
              ? () => {
                  const params = fBhk ? `?bhk=${fBhk}` : "";
                  router.push(`/property/${p.slug}${params}`);
                }
              : () => setModalProp(p);
            return (
            <div className="card" key={p.id}>
              <div className="ph" onClick={goDetail} style={p.slug ? { cursor: "pointer" } : undefined}>
                <CardPhotos gallery={p.gallery?.length ? p.gallery : [p.img]} title={p.title} />
                <span className="tag">{p.type === "sale" ? "For Sale" : "For Rent"}</span>
                {p.verified && <span className="ver">✓ Verified</span>}
                <span className="photos">📷 {p.photos}</span>
              </div>
              <div className="b">
                <div className="price">{fmt(p.price)}{p.type === "rent" && <small> /month</small>}</div>
                <div className="tt" onClick={goDetail}>{capFirst(p.title)}</div>
                <div className="lc">📍 {p.loc}, Kota{p.coaching ? " · 🎓 " + p.coaching : ""}</div>
                <div className="sp">
                  {p.bhk ? <span><b>{p.bhk}</b> BHK</span> : null}
                  {p.baths ? <span><b>{p.baths}</b> Bath</span> : null}
                  {p.sqft ? <span><b>{p.sqft.toLocaleString("en-IN")}</b> sqft</span> : null}
                </div>
                <div className="ft"><div className="dl">Partner: <b>{p.dealer.name}</b></div><button className="ct" onClick={p.slug ? goDetail : () => setModalProp(p)}>Contact</button></div>
              </div>
            </div>
            );
          })}
        </div>
        {list.length === 0 && <div className="empty">No properties match.<br />Try a wider budget or another locality.</div>}
        <div style={{ textAlign: "center", marginTop: 22 }}>
          {rem > 0 ? (
            <button className="btn-more" onClick={() => setShown((s) => s + 6)}>View more homes — {rem} more ↓</button>
          ) : shown > 6 && list.length > 6 ? (
            <button className="btn-more ghost" onClick={() => { setShown(6); scrollToId("listings"); }}>Show less ↑</button>
          ) : null}
        </div>
      </div></section>

      {/* DEALERS */}
      <section className="dealers" id="dealers"><div className="wrap">
        {dealers.length > 0 ? (
          <>
            <h2 className="sec">Our verified partners</h2>
            <p className="sub">Trusted local property partners across Kota</p>
            <div className="dgrid">
              {dealers.map((d) => (
                <div className="dcard" key={d.id}>
                  <div className="av">{d.name[0]}</div>
                  <h4>{d.name}</h4><div className="role">{d.role}</div>
                  <div className="st">
                    <div><b>{dealerCount(d.name)}</b>Homes</div>
                    <div><b>{d.years}</b>Years</div>
                    <div><b>⭐{d.rating}</b>Rating</div>
                  </div>
                  <button className="cl" onClick={() => startConcierge(null, window.location.pathname)}>📞 Get contact details</button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="dcta">
            <h2 className="sec">List Your Property. Get Genuine Leads.</h2>
            <p className="sub">Add your property on Prop100 and receive verified buyer &amp; tenant enquiries directly on WhatsApp.</p>
            <Link className="btn" href="/dealer/post">+ List Your Property With Us</Link>
          </div>
        )}
      </div></section>

      {/* WHY US */}
      <section className="why" id="why"><div className="wrap">
        <h2 className="sec">Why choose Prop100</h2>
        <p className="sub">Simple, honest and made for Kota</p>
        <div className="whygrid">
          <div className="whycard"><div className="ic">🛡️</div><h4>Verified listings</h4><p>Real photos, real prices. No fake posts.</p></div>
          <div className="whycard"><div className="ic">🤝</div><h4>Direct to partner</h4><p>Talk straight to the owner/partner.</p></div>
          <div className="whycard"><div className="ic">₹</div><h4>Free to browse &amp; contact</h4><p>No fee to search, shortlist or talk to a partner.</p></div>
          <div className="whycard"><div className="ic">📱</div><h4>Easy on mobile</h4><p>Fast and simple on any phone.</p></div>
        </div>
      </div></section>

      {/* BUY-SIDE COMMISSION COMPARISON */}
      <CommissionCompareSlider />

      {/* PROCESS */}
      <section id="process"><div className="wrap">
        <h2 className="sec">How it works</h2>
        <p className="sub">Find your home in 4 easy steps</p>
        <div className="steps">
          <div className="step"><div className="n">1</div><h4>Search</h4><p>Pick area, budget &amp; type.</p></div>
          <div className="step"><div className="n">2</div><h4>Shortlist</h4><p>Compare verified homes.</p></div>
          <div className="step"><div className="n">3</div><h4>Contact</h4><p>Call or WhatsApp the partner.</p></div>
          <div className="step"><div className="n">4</div><h4>Move in</h4><p>Visit and finalise the deal.</p></div>
        </div>
      </div></section>

      {/* ABOUT */}
      <section id="about" style={{ background: "var(--surface)" }}><div className="wrap">
        <div className="about">
          <img src={COACH_AREA_IMG} alt="About Prop100" />
          <div>
            <h2>About Prop100</h2>
            <p>We are a Kota-based property platform connecting buyers and tenants directly with trusted local partners. We started to fix a simple problem — fake listings, hidden prices and too many middlemen. Every home here is verified, with real photos and a direct line to the partner.</p>
            <p>From Talwandi to Kunhadi, we cover every corner of Kota — and we&apos;re especially handy for families looking near the coaching hubs.</p>
            <div className="aboutstats">
              <div><b>{properties.length}+</b><span>Properties</span></div>
              <div><b>{areas.length}</b><span>Areas</span></div>
            </div>
          </div>
        </div>
      </div></section>

      {/* FOOTER + INQUIRY */}
      <footer id="contact"><div className="wrap">
        <div className="fgrid">
          <div className="finq">
            <h4>Send an enquiry</h4>
            <p>Tell us what you need — we&apos;ll call you back.</p>
            <form onSubmit={footerEnquiry}>
              <input placeholder="Your name" value={fName} onChange={(e) => setFName(e.target.value)} required />
              <input placeholder="Phone number" inputMode="numeric" value={fPhone} onChange={(e) => setFPhone(e.target.value)} required />
              <select value={fIntent} onChange={(e) => setFIntent(e.target.value)}>
                <option>I want to Buy</option><option>I want to Rent</option><option>I want to Sell / List</option>
              </select>
              <textarea rows={2} placeholder="e.g. 2 BHK on rent in Talwandi, budget ₹15k" value={fMsg} onChange={(e) => setFMsg(e.target.value)} />
              <button className="sbtn">Request a call back</button>
            </form>
          </div>
          <div>
            <h5>Quick links</h5>
            <a href="#listings" onClick={() => setTab("sale")}>Buy property</a>
            <a href="#listings" onClick={() => setTab("rent")}>Rent a home</a>
            <a href="#areas">Explore areas</a>
            <a href="#dealers">Our partners</a>
            <a href="#why">Why choose us</a>
            <a href="#about">About us</a>
            <a onClick={() => setAdminOpen(true)} style={{ cursor: "pointer" }}>📊 Track deals (Admin)</a>
          </div>
          <div>
            <h5>Contact us</h5>
            <a href="tel:+919468528286">📞+91 94685 28286</a>
            <a href="mailto:hello@prop100.in">✉️ hello@prop100.in</a>
            <p>📍 Office: keshavpura, Kota,<br />Rajasthan 324005</p>
            <p>🕒 Open: 9 AM – 8 PM (Mon–Sat)</p>
          </div>
        </div>
        <div className="fbot">© 2026 Prop100 · Developed by Team Prop100.</div>
      </div></footer>

      {/* PROPERTY MODAL */}
      {modalProp && (
        <div className="mask show" onClick={(e) => { if (e.target === e.currentTarget) setModalProp(null); }}>
          <div className="modal">
            <div className="ph"><img src={modalProp.gallery[0]} alt={modalProp.title} /><button className="x" onClick={() => setModalProp(null)}>×</button></div>
            <div className="mb">
              <div className="price">{fmt(modalProp.price)}{modalProp.type === "rent" && <small style={{ fontSize: 13, color: "var(--muted)" }}> /month</small>}</div>
              <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>{capFirst(modalProp.title)}</div>
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 3 }}>📍 {modalProp.loc}, Kota{modalProp.coaching ? " · 🎓 near " + modalProp.coaching : ""}</div>
              <div className="specs">
                {modalProp.bhk ? <div className="s"><b>{modalProp.bhk}</b><span>Beds</span></div> : null}
                {modalProp.baths ? <div className="s"><b>{modalProp.baths}</b><span>Baths</span></div> : null}
                <div className="s"><b>{modalProp.sqft.toLocaleString("en-IN")}</b><span>Sqft</span></div>
                <div className="s"><b>{modalProp.ptype}</b><span>Type</span></div>
              </div>
              <p style={{ fontSize: 14, color: "#3a4452" }}>{modalProp.desc}</p>
              <div className="feat">{modalProp.features.map((f) => <span key={f}>✓ {f}</span>)}</div>
              <div className="dealer"><div className="av">{modalProp.dealer.name[0]}</div><div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>{modalProp.dealer.name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>✓ Verified · ⭐ {modalProp.dealer.rating} · {modalProp.furnish}</div></div></div>

              {/* lead-gated contact */}
              <div id="contactGate">
                {unlock.has(modalProp.id) ? (
                  revealPhones[modalProp.id] ? (
                    <div className="reveal">
                      <div className="tick">✓ Your details are shared with the partner.{unlockRef[modalProp.id] ? ` Reference: ${unlockRef[modalProp.id]}` : ""}</div>
                      <a className="btn" href={"tel:+" + revealPhones[modalProp.id]}>📞 Call {modalProp.dealer.name.split(" ")[0]}</a>
                      <a className="btn wa" href={`https://wa.me/${revealPhones[modalProp.id]}?text=${encodeURIComponent("Hi, I am interested in " + modalProp.title + " (Prop100)")}`} target="_blank" rel="noreferrer">💬 WhatsApp partner</a>
                      <p className="refnote">Mention this reference to the partner so your deal stays linked to Prop100.</p>
                    </div>
                  ) : (
                    <div className="reveal">
                      <div className="tick">✓ Your number was verified for this property.{unlockRef[modalProp.id] ? ` Reference: ${unlockRef[modalProp.id]}` : ""}</div>
                      <button className="btn" onClick={() => openLead({ propId: modalProp.id, dealerId: modalProp.dealer.id, title: modalProp.title, dealerName: modalProp.dealer.name, price: modalProp.price, propType: modalProp.type })}>Verify again to get contact</button>
                      <p className="refnote">Re-verify your number to reveal the partner&apos;s contact.</p>
                    </div>
                  )
                ) : (
                  <div className="lock">
                    <div className="lk">🔒</div><h4>Partner contact is protected</h4>
                    <p>We connect you directly to the partner — no middlemen. Share your details once to unlock the phone &amp; WhatsApp.</p>
                    <button className="btn" onClick={() => startConcierge(modalProp.id, window.location.pathname)}>Get contact details</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEALER-LEAD SUCCESS MODAL */}
      {dealerReveal && (
        <div className="mask show" onClick={(e) => { if (e.target === e.currentTarget) setDealerReveal(null); }}>
          <div className="modal">
            <div className="mb">
              <div style={{ textAlign: "center", fontSize: 42 }}>✅</div>
              <h2 style={{ textAlign: "center", fontSize: 20 }}>You&apos;re connected</h2>
              <p style={{ textAlign: "center", color: "var(--muted)", fontSize: 13, marginTop: 4 }}>Reference <b>{dealerReveal.ref}</b> · {dealerReveal.name}</p>
              <a className="btn" href={"tel:+" + dealerReveal.phone}>📞 Call {dealerReveal.name}</a>
              <a className="btn wa" href={`https://wa.me/${dealerReveal.phone}?text=${encodeURIComponent("Hi (Prop100 Ref " + dealerReveal.ref + ")")}`} target="_blank" rel="noreferrer">💬 WhatsApp</a>
              <p className="refnote">Quote this reference so your deal stays linked to Prop100.</p>
              <button className="btn-more" style={{ width: "100%", marginTop: 12 }} onClick={() => setDealerReveal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* LEAD GATEWAY — step 1: form / step 2: OTP */}
      {leadCtx && (
        <div className="mask show" onClick={(e) => {
          // Guard against the shorter OTP-step box exposing backdrop where the
          // taller form-step box used to be — a stray tap there must not
          // silently discard an OTP already sent. "← Change phone number"
          // inside the OTP step is the intentional way back instead.
          if (gatewayStep === "otp") return;
          if (e.target === e.currentTarget) { setLeadCtx(null); setGatewayStep("form"); }
        }}>
          <div className="modal"><div className="mb lf">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: 20 }}>
                {gatewayStep === "otp" ? "Enter OTP" : leadCtx.kind === "dealer" ? "Contact " + leadCtx.dealerName : "Get contact details"}
              </h2>
              <button onClick={() => { setLeadCtx(null); setGatewayStep("form"); }} style={{ fontSize: 22, color: "var(--muted)" }}>×</button>
            </div>

            {gatewayStep === "form" ? (
              <>
                <p style={{ color: "var(--muted)", fontSize: 14, margin: "6px 0 14px" }}>
                  {leadCtx.kind === "dealer"
                    ? <>Share your details to connect with <b>{leadCtx.dealerName}</b>.</>
                    : <>Share your details to unlock the contact for <b>{leadCtx.title}</b>.</>}
                </p>
                <input placeholder="Your name *" value={ldName} onChange={(e) => setLdName(e.target.value)} />
                <input placeholder="Phone number *" inputMode="numeric" value={ldPhone} onChange={(e) => setLdPhone(e.target.value)} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                  <input type="date" title="Moving in from?" value={ldMoveIn} onChange={(e) => setLdMoveIn(e.target.value)} style={{ marginBottom: 0 }} />
                  <select value={ldOccupants} onChange={(e) => setLdOccupants(e.target.value)} style={{ marginBottom: 0 }}>
                    <option value="1">1 person</option>
                    <option value="2">2 people</option>
                    <option value="3">3 people</option>
                    <option value="4">4+ people</option>
                  </select>
                </div>
                {leadCtx.propType === "sale" && (
                  <label className="consentRow">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                    />
                    <span>
                      I understand a buyer commission of <b>only 0.25% of the deal price</b> applies
                      only if I close this deal — 75% lesser than the market&apos;s standard commission.
                    </span>
                  </label>
                )}
                <button
                  className="btn"
                  onClick={submitContact}
                  disabled={submitting || (leadCtx.propType === "sale" && !consentChecked)}
                >
                  {submitting ? "Saving…" : "Get contact details →"}
                </button>
                <p className="refnote">
                  {leadCtx.propType === "sale"
                    ? "🔒 Your details are shared only with this partner — no spam. Buyer commission applies only on closing, never before."
                    : "🔒 Your details are shared only with this partner — no spam, no brokerage fee."}
                </p>
              </>
            ) : (
              <>
                <p style={{ color: "var(--muted)", fontSize: 14, margin: "6px 0 14px" }}>
                  Code sent to <b>+91 {ldPhone.replace(/\D/g, "").slice(0, 5)}XXXXX</b>. Expires in 10 min.
                </p>
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="6-digit OTP"
                  maxLength={6}
                  value={ldOtp}
                  onChange={(e) => { setLdOtp(e.target.value.replace(/\D/g, "").slice(0, 6)); setOtpError(""); }}
                  style={{ letterSpacing: 8, fontSize: 22, textAlign: "center" }}
                  autoFocus
                  disabled={otpAttempts >= 3}
                />
                {otpError && <p style={{ color: "var(--red)", fontSize: 13, marginBottom: 10, marginTop: -4 }}>{otpError}</p>}
                {otpAttempts >= 3 ? (
                  <p style={{ color: "var(--red)", fontSize: 13, marginBottom: 10, textAlign: "center" }}>Too many incorrect attempts. Request a new OTP below.</p>
                ) : (
                  <button className="btn" onClick={submitLead} disabled={submitting}>
                    {submitting ? "Verifying…" : "Verify & unlock contact"}
                  </button>
                )}
                <button onClick={sendOtp} disabled={submitting || resendCooldown > 0} style={{ display: "block", width: "100%", marginTop: 10, color: "var(--muted)", fontSize: 13, padding: "8px 0", textAlign: "center" }}>
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Didn't receive it? Resend OTP"}
                </button>
                <button onClick={() => setGatewayStep("form")} style={{ display: "block", width: "100%", marginTop: 4, color: "var(--muted)", fontSize: 13, padding: "8px 0", textAlign: "center" }}>
                  ← Change phone number
                </button>
              </>
            )}
          </div></div>
        </div>
      )}

      {/* ADMIN DEAL TRACKER — full dashboard is item 5 in the build plan */}
      {adminOpen && (
        <div className="mask show" onClick={(e) => { if (e.target === e.currentTarget) setAdminOpen(false); }}>
          <div className="modal" style={{ maxWidth: 480 }}><div className="mb">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ fontSize: 20 }}>📊 Deal tracker</h2>
              <button onClick={() => setAdminOpen(false)} style={{ fontSize: 22, color: "var(--muted)" }}>×</button>
            </div>
            <div style={{ textAlign: "center", padding: "32px 10px" }}>
              <div style={{ fontSize: 38, marginBottom: 12 }}>🗄️</div>
              <p style={{ fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>Leads are now saved to Supabase</p>
              <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 20, lineHeight: 1.6 }}>
                The admin dashboard is being built. Until then, view all leads in your Supabase project → Table Editor → leads table.
              </p>
              <button className="btn-more" onClick={() => setAdminOpen(false)}>Close</button>
            </div>
          </div></div>
        </div>
      )}

      {/* CHATBOT */}
      {!chatOpen && (
        <button className="chatfab" onClick={toggleChat}><span className="pulse" />💬</button>
      )}
      <div className={"chatbox" + (chatOpen ? " show" : "")}>
        <div className="chathead">
          <div className="bava">🤖</div>
          <div className="t"><b>Kota Assistant</b><span>● Online · ask me anything</span></div>
          <button className="cl" onClick={() => setChatOpen(false)}>×</button>
        </div>
        <div className="chatbody" ref={chatBodyRef}>
          {msgs.map((m, i) => {
            if ("text" in m) return <div key={i} className={"msg " + m.who} dangerouslySetInnerHTML={{ __html: m.text.replace(/\n/g, "<br/>") }} />;
            if ("dealers" in m) return (
              <div key={i}>
                {m.dealers.map((d) => (
                  <div key={d.id} className="msg bot" style={{ marginBottom: 8 }}>
                    <b>{d.name}</b> · {d.role}<br />⭐ {d.rating} · <button onClick={() => dealerLead(d.name, d.id)} style={{ color: "var(--red)", fontWeight: 700 }}>Get contact →</button>
                  </div>
                ))}
              </div>
            );
            return (
              <div key={i}>
                {m.cards.map((p) => (
                  <div key={p.id} className="msg bot" style={{ padding: 8, maxWidth: "95%" }}>
                    <div className="chatmini" onClick={() => setModalProp(p)} style={{ cursor: "pointer" }}>
                      <img src={p.img} alt={p.title} />
                      <div><div className="pr">{fmt(p.price)}{p.type === "rent" ? " /mo" : ""}</div><div className="tt">{p.title}</div><div className="tt">📍 {p.loc}</div></div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
          {chatLoading && (
            <div className="msg bot" style={{ padding: "10px 14px", letterSpacing: 2 }}>
              <span style={{ animation: "none" }}>•••</span>
            </div>
          )}
        </div>
        <div className="qreplies">
          {!chatLoading && qreplies.map((q) => <button key={q} className="qr" onClick={() => handleChat(q)}>{q}</button>)}
        </div>
        <div className="chatin">
          <input
            placeholder="Type here… e.g. hostel near Allen"
            value={chatInput}
            disabled={chatLoading}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !chatLoading) { handleChat(chatInput.trim()); setChatInput(""); } }}
          />
          <button disabled={chatLoading} onClick={() => { handleChat(chatInput.trim()); setChatInput(""); }}>➤</button>
        </div>
      </div>

      {/* TOAST */}
      <div className={"toast" + (toast ? " show" : "")}>{toast}</div>
    </>
  );
}
