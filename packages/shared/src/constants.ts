export const APP_NAME = "UniBuzz";
/** The wordmark in the app's Home top bar (Instagram puts its logotype there), with the feed dropdown next to it. */
export const HOME_BRAND = "UniBuzz";
/** The line under the wordmark at every signed-out entry point, verbatim. */
export const APP_TAGLINE =
  "A private social network for university life — connecting students, clubs, events, campus news, housing, roommates, and the student marketplace in one place.";

export const DEFAULT_PAGE_SIZE = 12;
export const MESSAGES_PAGE_SIZE = 50;
export const MAX_IMAGES_PER_LISTING = 12;
/** Originals are stored untouched; 25 MB covers phone and camera photos. */
export const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
export const STORAGE_BUCKET = "uploads";

export const CURRENCIES = ["USD", "CAD", "GBP", "EUR", "AUD", "NZD", "NPR", "INR", "SGD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const ITEM_CATEGORIES = [
  { value: "mattress_bedding", label: "Mattress & bedding" },
  { value: "furniture", label: "Furniture" },
  { value: "desk_chair", label: "Desk & chair" },
  { value: "kitchen", label: "Kitchen & appliances" },
  { value: "electronics", label: "Electronics" },
  { value: "textbooks", label: "Textbooks" },
  { value: "decor", label: "Decor & lighting" },
  { value: "storage", label: "Storage & organisation" },
  { value: "bikes_transport", label: "Bikes & transport" },
  { value: "clothing", label: "Clothing" },
  { value: "sports", label: "Sports & fitness" },
  { value: "other", label: "Other" },
] as const;
export type ItemCategoryValue = (typeof ITEM_CATEGORIES)[number]["value"];
export const ITEM_CATEGORY_VALUES = ITEM_CATEGORIES.map((c) => c.value) as [
  ItemCategoryValue,
  ...ItemCategoryValue[],
];

export const ITEM_CONDITIONS = [
  { value: "new", label: "New" },
  { value: "like_new", label: "Like new" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
] as const;

export const ITEM_STATUSES = [
  { value: "available", label: "Available" },
  { value: "sold", label: "Sold" },
  { value: "archived", label: "Archived" },
] as const;

export const LISTING_STATUSES = [
  { value: "active", label: "Active" },
  { value: "rented", label: "Rented" },
  { value: "archived", label: "Archived" },
] as const;

export const AMENITIES = [
  { value: "wifi", label: "Wi-Fi" },
  { value: "laundry", label: "Laundry" },
  { value: "parking", label: "Parking" },
  { value: "gym", label: "Gym" },
  { value: "ac", label: "Air conditioning" },
  { value: "heating", label: "Heating" },
  { value: "dishwasher", label: "Dishwasher" },
  { value: "balcony", label: "Balcony" },
  { value: "study_room", label: "Study room" },
  { value: "security", label: "Security" },
  { value: "bike_storage", label: "Bike storage" },
  { value: "elevator", label: "Elevator" },
] as const;
export type AmenityValue = (typeof AMENITIES)[number]["value"];
export const AMENITY_VALUES = AMENITIES.map((a) => a.value) as [AmenityValue, ...AmenityValue[]];

export const ROOMMATE_POST_TYPES = [
  { value: "has_room", label: "I have a room, looking for a roommate" },
  { value: "needs_room", label: "I'm looking for a room / roommates" },
] as const;

export const GENDER_PREFERENCES = [
  { value: "any", label: "Any" },
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "nonbinary", label: "Non-binary" },
] as const;

export const SLEEP_SCHEDULES = ["Early bird", "Night owl", "Flexible"] as const;
export const CLEANLINESS_LEVELS = ["Very tidy", "Average", "Relaxed"] as const;

export const APARTMENT_SORTS = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "distance", label: "Closest to campus" },
] as const;
export type ApartmentSort = (typeof APARTMENT_SORTS)[number]["value"];

export const ITEM_SORTS = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
] as const;
export type ItemSort = (typeof ITEM_SORTS)[number]["value"];

export function labelFor<T extends readonly { value: string; label: string }[]>(
  options: T,
  value: string | null | undefined,
): string {
  if (!value) return "";
  return options.find((o) => o.value === value)?.label ?? value;
}

/** Distances are shown in miles (US campus) but stored in kilometres. */
export const DISTANCE_UNIT: "mi" | "km" = "mi";
export const KM_PER_MILE = 1.609344;
/** "Within N miles of campus" filter options. */
export const RADIUS_OPTIONS_MILES = [1, 2, 5, 10] as const;

/** Texas State University, San Marcos: the default map centre when nothing else is known. */
export const DEFAULT_MAP_CENTER = { latitude: 29.8884, longitude: -97.9384 } as const;
export const DEFAULT_MAP_ZOOM = 13;

/** OpenStreetMap tiles are free for light use; switch to a provider key for heavy traffic. */
export const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const DEFAULT_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** Push token platforms accepted by the device_push_tokens table. */
export const PUSH_PLATFORMS = ["ios", "android", "web"] as const;

/** Video */
export const MAX_VIDEOS_PER_LISTING = 3;
export const MAX_VIDEO_SIZE_BYTES = 2 * 1024 * 1024 * 1024;
/** The longest video anyone uploads (10 minutes): the server refuses a longer one and deletes it at the provider (migration 55). */
export const MAX_VIDEO_DURATION_SECONDS = 600;
/** New videos a day per person, as the database counts them (migration 55). */
export const MAX_VIDEO_UPLOADS_PER_DAY = 30;
/** How old a signed webhook from the video provider may be, in seconds, before it is refused as a replay. */
export const MUX_WEBHOOK_TOLERANCE_SECONDS = 300;
export const MUX_STREAM_BASE = "https://stream.mux.com";
export const MUX_IMAGE_BASE = "https://image.mux.com";

/** What to film for an apartment tour, shown as a checklist while recording. */
export const TOUR_CHECKLIST = [
  { key: "door", label: "Front door", hint: "Start outside and walk in" },
  { key: "living", label: "Living room", hint: "Slow pan across the room" },
  { key: "kitchen", label: "Kitchen", hint: "Counters, appliances, storage" },
  { key: "bedroom", label: "Bedroom", hint: "Bed area, closet, window" },
  { key: "bathroom", label: "Bathroom", hint: "Shower, sink, toilet" },
  { key: "view", label: "View from the window", hint: "What do you see outside?" },
] as const;

/** Home feed */
export const MAX_IMAGES_PER_POST = 12;
export const REELS_PAGE_SIZE = 8;
/** A post's or reel's title, shown in bold over its caption (migration 44). */
export const POST_TITLE_MAX = 100;
/**
 * Who can see a post or reel (migration 44), chosen on the publish screen: students at the author's own campus,
 * students at every campus, friends only (people who follow each other), or people the author picks one by one. The
 * database enforces it (a restrictive policy on feed_posts), so a post never reaches anyone outside it. Posts made
 * before migration 44 are Global, as every post was. The campus choice is shown with the university's name
 * ("Texas State"), see campusLabel in format.ts.
 */
export const POST_AUDIENCES = [
  { value: "campus", label: "Campus only", hint: "Only students at your university" },
  { value: "global", label: "Global", hint: "Students at every campus on UniBuzz" },
  { value: "friends", label: "Friends only", hint: "People you follow who follow you back" },
  { value: "selected", label: "Selected people", hint: "Only the people you choose" },
] as const;
export type PostAudience = (typeof POST_AUDIENCES)[number]["value"];
export const POST_AUDIENCE_VALUES = POST_AUDIENCES.map((a) => a.value) as [PostAudience, ...PostAudience[]];
/**
 * The column's default: what a post is when its writer says nothing (the website's form, older apps, every post made
 * before audiences): Global.
 */
export const DEFAULT_POST_AUDIENCE: PostAudience = "global";
/**
 * Where the app's composer starts a new post: the author's own campus (the user's choice, 2026-10-26), or Global for
 * someone without a university, who has no campus to keep it to.
 */
export function startingAudience(universityId: string | null | undefined): PostAudience {
  return universityId ? "campus" : "global";
}
/** The most people a "Selected people" post can be shown to. */
export const MAX_POST_VIEWERS = 50;
/**
 * Who can see a roommate post or a Marketplace item (20261105000000_anonymous_listings.sql): the post audiences without
 * "Selected people" (a listing is for people its poster does not know yet), kept by the database the same way.
 */
export type ListingAudience = Exclude<PostAudience, "selected">;
export const LISTING_AUDIENCE_VALUES: [ListingAudience, ...ListingAudience[]] = ["campus", "global", "friends"];
export const LISTING_AUDIENCES = POST_AUDIENCES.filter((a): a is (typeof POST_AUDIENCES)[number] & { value: ListingAudience } => a.value !== "selected");
/** A listing's column default, as for posts: Global. */
export const DEFAULT_LISTING_AUDIENCE: ListingAudience = "global";
/**
 * The sections of Home, left to right, like TikTok's top tabs: swiping the page moves between them.
 * "Orbit" (internally `foryou`) is the landing tab and blends Posts and Reels (see blendForYou); Buzz threads show only on the Buzz tab.
 */
export const HOME_SECTIONS = [
  { value: "foryou", label: "Orbit" },
  { value: "buzz", label: "Buzz" },
  { value: "posts", label: "Posts" },
  { value: "reels", label: "Reels" },
] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number]["value"];
export const DEFAULT_HOME_SECTION: HomeSection = "foryou";
/**
 * Sections that stay out of the tab row (and the app's pager): Posts is still a section with its address (/?tab=posts),
 * its feed and its data, and the For you blend keeps carrying posts (and reels); it just has no tab of its own.
 */
export const HIDDEN_HOME_SECTIONS: readonly HomeSection[] = ["posts"];
/** The tabs Home shows, left to right: Orbit | Buzz | Reels. */
export const HOME_TABS = HOME_SECTIONS.filter((s) => !HIDDEN_HOME_SECTIONS.includes(s.value));
/**
 * Where a Home section lives on the website. The landing section keeps the clean "/" address, the others
 * use ?tab=. Extra parameters (for example { university: "all" }) are kept; empty ones are dropped.
 */
export function homeSectionHref(section: HomeSection, params: Record<string, string | undefined | null> = {}): string {
  const query = new URLSearchParams();
  if (section !== DEFAULT_HOME_SECTION) query.set("tab", section);
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const s = query.toString();
  return s ? `/?${s}` : "/";
}
/**
 * How many rows of each kind one page of "For you" asks for: posts carry the feed, reels are spread between
 * them. A full page is 8 rows. Buzz has no share here: its threads stay on the Buzz tab.
 */
export const FOR_YOU_PAGE = { posts: 6, reels: 2 } as const;

/**
 * The pages of the Housing (Explore) tab, left to right: the two housing halves, then the Marketplace right after
 * Roommates. Apartments is the landing page, labelled "Housing"; swiping the page moves between them. On the website each
 * page keeps its own address (/apartments, /roommates, /marketplace), so listing links, filters and saved searches are
 * unchanged.
 */
/**
 * The kinds of event the Events tab sorts by (events.category, migration 61), in the order the category pills show
 * them. The sync guesses one from a calendar's own words (categoryFromText); members pick one when they publish.
 */
export const EVENT_CATEGORIES = [
  { value: "academic", label: "Academic" },
  { value: "career", label: "Career" },
  { value: "social", label: "Social" },
  { value: "sports", label: "Sports" },
  { value: "music", label: "Music" },
  { value: "arts", label: "Arts" },
  { value: "tech", label: "Tech" },
  { value: "wellness", label: "Wellness" },
  { value: "cultural", label: "Cultural" },
  { value: "service", label: "Service" },
  { value: "faith", label: "Faith" },
  { value: "other", label: "Other" },
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number]["value"];
export const EVENT_CATEGORY_VALUES = EVENT_CATEGORIES.map((c) => c.value) as [EventCategory, ...EventCategory[]];
/** What an organization is: a student club, a student organization, a university department, or the university itself (organizations.kind). */
export const ORGANIZATION_KINDS = [
  { value: "club", label: "Student club" },
  { value: "organization", label: "Student organization" },
  { value: "department", label: "University department" },
  { value: "university", label: "University" },
] as const;
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number]["value"];
/** "Student club", "University department", …; "Organization" for a kind this build does not know. */
export function organizationKindLabel(kind: string | null | undefined): string {
  return ORGANIZATION_KINDS.find((k) => k.value === kind)?.label ?? "Organization";
}
export const ORGANIZATION_KIND_VALUES = ORGANIZATION_KINDS.map((k) => k.value) as [OrganizationKind, ...OrganizationKind[]];
/**
 * The Events tab's three pages: the ranked page (official and students' events together, each card saying whose it
 * is), then in time order the official events (the campus's calendars and verified organizations) and the unofficial
 * ones (students' own).
 */
export const EVENT_SECTIONS = [
  { value: "foryou", label: "For you" },
  { value: "official", label: "Official" },
  { value: "unofficial", label: "Unofficial" },
] as const;
export type EventSection = (typeof EVENT_SECTIONS)[number]["value"];
export const EVENT_TITLE_MAX = 160;
export const EVENT_DESCRIPTION_MAX = 5000;
export const EVENT_LOCATION_MAX = 200;
export const ORGANIZATION_NAME_MAX = 80;
export const ORGANIZATION_DESCRIPTION_MAX = 1000;
/** An organization's services (migration 82): a short list for its profile. */
export const ORGANIZATION_SERVICES_MAX = 20;
export const ORGANIZATION_SERVICE_MAX = 80;
export const ORGANIZATION_PHONE_MAX = 40;
export const ORGANIZATION_ADDRESS_MAX = 240;
/** A student posts at most this many events a day (the database refuses the next). */
export const STUDENT_EVENTS_PER_DAY = 5;
/**
 * Events per page of Official and Unofficial. For you asks for this many of the soonest official events and as many of
 * what people posted (listForYouEvents), and shows at most this many once ranked (forYouEvents): a page's likes,
 * comments and Going are read for 200 events in one call.
 */
export const EVENTS_PAGE_SIZE = 40;
export const FOR_YOU_EVENTS_POOL = 200;
/** How far ahead a feed sync takes events, and how far back it still updates them (an event that ran yesterday may be marked cancelled today). */
export const EVENT_SYNC_DAYS_AHEAD = 120;
export const EVENT_SYNC_DAYS_BACK = 1;

export const HOUSING_SECTIONS = [
  { value: "apartments", label: "Housing" },
  { value: "roommates", label: "Roommate" },
  { value: "marketplace", label: "Marketplace" },
] as const;
export type HousingSection = (typeof HOUSING_SECTIONS)[number]["value"];
export const DEFAULT_HOUSING_SECTION: HousingSection = "apartments";
/** Where a Housing section lives on the website, with optional query parameters (empty ones are dropped). */
export function housingSectionHref(section: HousingSection, params: Record<string, string | undefined | null> = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const s = query.toString();
  return s ? `/${section}?${s}` : `/${section}`;
}

/** Buzz photos are re-encoded on the device before upload so camera metadata (GPS, device) cannot identify the author. */
export const BUZZ_IMAGE_MAX_DIMENSION = 2560;
export const BUZZ_IMAGE_QUALITY = 0.9;

/** How long a mute lasts; "forever" is until unmuted. */
export const MUTE_DURATIONS = [
  { value: "1h", label: "1 hour", hours: 1 },
  { value: "8h", label: "8 hours", hours: 8 },
  { value: "24h", label: "24 hours", hours: 24 },
  { value: "forever", label: "Until unmuted", hours: null },
] as const;

/** The business portal (UniBuzz Business, at /business): businesses post listings and deals, and answer students' inquiries. */
export const BUSINESS_PORTAL_NAME = "UniBuzz Business";
export const BUSINESS_PORTAL_TAGLINE = "Reach verified university students with posts and ads they actually want to see.";
/** Any legitimate business. 'food' is restaurants and cafés, 'housing' apartments and property ('startup' since migration 50). */
export const BUSINESS_CATEGORIES = [
  { value: "food", label: "Restaurants & cafés" },
  { value: "housing", label: "Apartments & housing" },
  { value: "retail", label: "Retail" },
  { value: "startup", label: "Startup" },
  { value: "services", label: "Service provider" },
  { value: "fitness", label: "Fitness & wellness" },
  { value: "entertainment", label: "Entertainment & events" },
  { value: "education", label: "Education & tutoring" },
  { value: "other", label: "Other" },
] as const;
export type BusinessCategoryValue = (typeof BUSINESS_CATEGORIES)[number]["value"];
export const BUSINESS_CATEGORY_VALUES = BUSINESS_CATEGORIES.map((c) => c.value) as [BusinessCategoryValue, ...BusinessCategoryValue[]];
export function businessCategoryLabel(value: string | null | undefined): string {
  return BUSINESS_CATEGORIES.find((c) => c.value === value)?.label ?? "Other";
}
export const BUSINESS_STATUSES = [
  { value: "pending", label: "Awaiting review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "suspended", label: "Suspended" },
] as const;
export const DEAL_STATUSES = [
  { value: "active", label: "Live" },
  { value: "paused", label: "Paused" },
  { value: "archived", label: "Archived" },
] as const;
export type DealStatusValue = (typeof DEAL_STATUSES)[number]["value"];
export const DEAL_STATUS_VALUES = DEAL_STATUSES.map((s) => s.value) as [DealStatusValue, ...DealStatusValue[]];

// --- UniBuzz Business v2 (migrations 49 and 50) ----------------------------------------------------------------------
/** The team's roles and what each may do (the database's business_can() decides; this is what the portal says). */
export const BUSINESS_TEAM_ROLES = [
  { value: "owner", label: "Owner", description: "Everything, and the only one who makes admins." },
  { value: "admin", label: "Admin", description: "The profile, the team, posts, ads and their budgets, the inbox and analytics." },
  { value: "editor", label: "Editor", description: "Posts, listings, ad drafts and the inbox. Cannot submit ads or manage the team." },
  { value: "analyst", label: "Analyst", description: "Analytics only. Never sees students' messages." },
] as const;
export type BusinessTeamRoleValue = (typeof BUSINESS_TEAM_ROLES)[number]["value"];
export const BUSINESS_INVITE_ROLE_VALUES = ["admin", "editor", "analyst"] as const;
export function teamRoleLabel(value: string | null | undefined): string {
  return BUSINESS_TEAM_ROLES.find((r) => r.value === value)?.label ?? "Editor";
}

/** What a business post is. Every v1 deal is a "deal". */
export const POST_KINDS = [
  { value: "update", label: "Update" },
  { value: "product", label: "Product" },
  { value: "service", label: "Service" },
  { value: "deal", label: "Deal" },
  { value: "event", label: "Event" },
  { value: "promotion", label: "Promotion" },
] as const;
export type PostKindValue = (typeof POST_KINDS)[number]["value"];
export const POST_KIND_VALUES = POST_KINDS.map((k) => k.value) as [PostKindValue, ...PostKindValue[]];
export function postKindLabel(value: string | null | undefined): string {
  return POST_KINDS.find((k) => k.value === value)?.label ?? "Post";
}
/** Photos per post or ad, and the post rate limit the database enforces. */
export const BUSINESS_MEDIA_MAX = 10;
export const BUSINESS_POSTS_PER_DAY = 30;

export const AD_OBJECTIVES = [
  { value: "awareness", label: "Reach", description: "Be seen by as many students on your campuses as possible." },
  { value: "traffic", label: "Website visits", description: "Send students to your site, menu or booking page." },
  { value: "engagement", label: "Profile visits", description: "Bring students to your UniBuzz profile and posts." },
  { value: "messages", label: "Messages", description: "Start conversations: students message you, you reply." },
] as const;
export type AdObjectiveValue = (typeof AD_OBJECTIVES)[number]["value"];
export const AD_OBJECTIVE_VALUES = AD_OBJECTIVES.map((o) => o.value) as [AdObjectiveValue, ...AdObjectiveValue[]];

/** Where an ad runs: For You and Reels for every ad but housing, Housing for housing ads only (the database enforces it). */
export const AD_PLACEMENTS = [
  { value: "for_you", label: "For You", description: "Between posts in the Home feed." },
  { value: "reels", label: "Reels", description: "Full screen between reels. Needs one vertical video." },
  { value: "housing", label: "Housing", description: "Between listings in Explore › Housing. Housing ads only." },
] as const;
export type AdPlacementValue = (typeof AD_PLACEMENTS)[number]["value"];

/** The button under an ad. The link ones need an address; "View listing" and "Get offer" can open what the ad promotes. */
export const AD_CTAS = [
  { value: "learn_more", label: "Learn more", needsUrl: true },
  { value: "shop_now", label: "Shop now", needsUrl: true },
  { value: "order_now", label: "Order now", needsUrl: true },
  { value: "book_now", label: "Book now", needsUrl: true },
  { value: "sign_up", label: "Sign up", needsUrl: true },
  { value: "get_offer", label: "Get offer", needsUrl: false },
  { value: "view_listing", label: "View listing", needsUrl: false },
  { value: "message", label: "Send message", needsUrl: false },
  { value: "visit_profile", label: "Visit profile", needsUrl: false },
] as const;
export type AdCtaValue = (typeof AD_CTAS)[number]["value"];
export const AD_CTA_VALUES = AD_CTAS.map((c) => c.value) as [AdCtaValue, ...AdCtaValue[]];
export function adCtaLabel(value: string | null | undefined): string {
  return AD_CTAS.find((c) => c.value === value)?.label ?? "Learn more";
}

export const AD_STATUSES = [
  { value: "draft", label: "Draft" },
  { value: "pending_review", label: "In review" },
  { value: "scheduled", label: "Scheduled" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
  { value: "rejected", label: "Rejected" },
] as const;
export type AdStatusValue = (typeof AD_STATUSES)[number]["value"];
export function adStatusLabel(value: string | null | undefined): string {
  return AD_STATUSES.find((st) => st.value === value)?.label ?? "Draft";
}

/** The limits the database checks when an ad is submitted (ad_problems()), so the Ads Manager can say them first. */
export const AD_MIN_BUDGET_CENTS = 1000;
export const AD_MAX_DAYS = 90;
export const AD_REELS_MAX_SECONDS = 60;
export const AD_VIDEO_MAX_SECONDS = 120;
export const AD_CAPTION_MAX = 2200;
export const AD_HEADLINE_MAX = 80;
/** One ad at most for every this many organic posts, reels or listings: "about one per 8 to 10". */
export const ADS_EVERY = 9;
/**
 * The organic row a feed's first ad follows; ADS_EVERY rows apart after it. Each feed's first page has 8 to 12 rows
 * (FOR_YOU_PAGE, REELS_PAGE_SIZE, DEFAULT_PAGE_SIZE), so a first ad only after the 9th row meant no ad on any first
 * page, and none at all on a campus with fewer than 9 posts.
 */
export const ADS_FIRST_AFTER = 3;

export const BUSINESS_REPORT_REASONS = [
  { value: "misleading", label: "Misleading or false" },
  { value: "scam", label: "Scam or fraud" },
  { value: "discrimination", label: "Discriminatory (for example housing)" },
  { value: "offensive", label: "Offensive" },
  { value: "prohibited", label: "Prohibited product or service" },
  { value: "spam", label: "Spam" },
  { value: "other", label: "Something else" },
] as const;
/**
 * Staff roles for CampConnect Admin (apps/admin: owner > admin > moderator). The database enforces them; these drive its
 * UI. The website's staff console has its own two (trust-safety's StaffRole: moderator, admin; owners count as admins).
 */
export const STAFF_ROLES = [
  { value: "owner", label: "Owner", description: "Everything, including adding and removing owners and admins." },
  { value: "admin", label: "Admin", description: "Runs the admin section day to day and manages moderators." },
  { value: "moderator", label: "Moderator", description: "Reviews reports and content. Cannot change the team." },
] as const;
export type AdminStaffRole = (typeof STAFF_ROLES)[number]["value"];
export const STAFF_ROLE_VALUES = STAFF_ROLES.map((r) => r.value) as [AdminStaffRole, ...AdminStaffRole[]];
export const STAFF_ROLE_RANK: Record<AdminStaffRole, number> = { owner: 3, admin: 2, moderator: 1 };
/**
 * Every role on the staff list: the platform's three above, and campus admins (migration 72), who act for their own
 * campuses only. A campus admin has no rank: what they may do is given by permission (staff_role_permissions() in SQL,
 * apps/admin lib/permissions.ts), never by comparing ranks, so code that ranks roles must take AdminStaffRole only.
 */
export type StaffListRole = AdminStaffRole | "campus_admin";
export const CAMPUS_ADMIN_ROLE = { value: "campus_admin", label: "Campus admin", description: "Moderation, students and the events calendar of their own campuses only. Appointed by owners." } as const;
export const STAFF_ROLE_LABELS: Record<StaffListRole, string> = { owner: "Owner", admin: "Admin", moderator: "Moderator", campus_admin: "Campus admin" };
/** Whether a role is one of the platform's three (owner, admin, moderator), the ones with a rank. */
export function isPlatformRole(role: string | null | undefined): role is AdminStaffRole {
  return role === "owner" || role === "admin" || role === "moderator";
}

/** The eight kinds of content staff can hide, restore and delete: the names reports.target_type uses ('profile' is handled by suspension instead). */
export const MODERATION_TARGET_TYPES = [
  { value: "apartment", label: "Apartment listing" },
  { value: "item", label: "Marketplace item" },
  { value: "roommate", label: "Roommate post" },
  { value: "post", label: "Post or reel" },
  { value: "comment", label: "Comment" },
  { value: "message", label: "Message" },
  { value: "buzz", label: "Buzz thread" },
  { value: "buzz_comment", label: "Buzz reply" },
] as const;
export const MODERATION_TARGET_TYPE_VALUES = MODERATION_TARGET_TYPES.map((t) => t.value) as [(typeof MODERATION_TARGET_TYPES)[number]["value"], ...(typeof MODERATION_TARGET_TYPES)[number]["value"][]];

/** What staff record when they close a report (reports.decision). "Dismissed" sets the report's status to dismissed; every other decision sets it to reviewed. */
export const REPORT_DECISIONS = [
  { value: "dismissed", label: "Dismissed" },
  { value: "content_hidden", label: "Content hidden" },
  { value: "content_deleted", label: "Content deleted" },
  { value: "user_suspended", label: "User suspended" },
  { value: "warning", label: "Warning given" },
  { value: "no_action", label: "No action needed" },
] as const;
export const REPORT_DECISION_VALUES = REPORT_DECISIONS.map((d) => d.value) as [(typeof REPORT_DECISIONS)[number]["value"], ...(typeof REPORT_DECISIONS)[number]["value"][]];

/** Different eligible people whose reports hide content automatically (report_auto_hide_threshold() in SQL). */
export const AUTO_HIDE_THRESHOLD = 10;

/** Where an automatically hidden item stands (report_auto_hides.status). */
export const AUTO_HIDE_STATUSES = [
  { value: "pending", label: "Waiting for review" },
  { value: "upheld", label: "Kept hidden" },
  { value: "restored", label: "Restored" },
  { value: "deleted", label: "Deleted" },
] as const;

/** The media clean-up queue (media_jobs.kind): work on storage and Mux that SQL cannot do itself, performed by the app-side worker with the service role. */
export const MEDIA_JOB_KINDS = [
  { value: "quarantine", label: "Move a hidden photo out of the public bucket" },
  { value: "release", label: "Move a restored photo back to the public bucket" },
  { value: "delete_object", label: "Remove a deleted photo from storage" },
  { value: "delete_prefix", label: "Remove everything a deleted account uploaded to one folder" },
  { value: "mux_disable", label: "Turn off playback of a hidden video" },
  { value: "mux_enable", label: "Turn playback of a restored video back on" },
  { value: "mux_delete", label: "Delete a removed video from Mux" },
] as const;
export const MEDIA_JOB_KIND_VALUES = MEDIA_JOB_KINDS.map((k) => k.value) as [(typeof MEDIA_JOB_KINDS)[number]["value"], ...(typeof MEDIA_JOB_KINDS)[number]["value"][]];
