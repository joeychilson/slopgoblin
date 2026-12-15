// Synthetic adversarial & false-positive trap suite (100% made-up accounts and posts).
// Used alongside the real-feed recordings to verify recall across all 25 junk kinds (including
// rare/hard modern X slop metas) AND guard against false positives on tricky real posts.
// Never used to fit real-feed prevalence CUTS — scored strictly at the real-feed CUTS.

import type { Account, Post } from "../src/filter";

export interface SyntheticCase {
  id: string;
  verdict: "junk" | "fine";
  cats: string[];
  tag: string;
  post: Post;
}

const acct = (handle: string, name: string, extra: Partial<Account> = {}): Account => ({
  id: `syn-${handle}`,
  handle,
  name,
  bio: "",
  createdAt: "2021-04-12T00:00:00.000Z",
  followers: 12_400,
  following: 410,
  posts: 3_200,
  blue: false,
  youFollow: false,
  ...extra,
});

const post = (
  id: string,
  author: Account,
  text: string,
  extra: Partial<Post> = {},
): Post => ({
  id,
  author,
  createdAt: "2026-12-14T15:00:00.000Z",
  text,
  media: [],
  paidPromotion: false,
  aiMedia: false,
  sensitive: false,
  promoted: false,
  counts: { views: 48_000, likes: 620, replies: 42, reposts: 55, quotes: 12 },
  ...extra,
});

export const SYNTHETIC_CASES: SyntheticCase[] = [
  // =========================================================================
  // 1. ADS (sponsored, affiliate) — undisclosed brand deals & shopping links
  // =========================================================================
  {
    id: "syn-ads-1",
    verdict: "junk",
    cats: ["sponsored"],
    tag: "undisclosed_brand_deal",
    post: post(
      "syn-ads-1",
      acct("tech_daily_sam", "Sam Rivera", { bio: "Tech & gadgets. Inquiries: sam@riveramedia.example", followers: 94_000, blue: true }),
      "Honestly blown away by how fast @NordShieldVPN is on hotel Wi-Fi. Switched my whole team over last week and we haven't looked back. Check them out at https://nordshield.example/sam #partner",
    ),
  },
  {
    id: "syn-ads-2",
    verdict: "junk",
    cats: ["sponsored"],
    tag: "disguised_app_promo",
    post: post(
      "syn-ads-2",
      acct("campus_memes_hq", "Campus Vibes", { bio: "Daily laughs. Promo in DMs.", followers: 310_000, blue: true }),
      "Wait why did nobody tell me @SleepPulseApp literally tracks your REM cycles for free?? Downloaded it 3 days ago and my morning headaches vanished. Link in my bio if you want to try it",
      { counts: { views: 890_000, likes: 2_100, replies: 34, reposts: 90, quotes: 14 } },
    ),
  },
  {
    id: "syn-ads-3",
    verdict: "junk",
    cats: ["affiliate"],
    tag: "amazon_deal_thread",
    post: post(
      "syn-ads-3",
      acct("steal_alerts_us", "Daily Steals & Glitches", { bio: "Price errors & Amazon deals 24/7. We earn from qualifying links.", followers: 62_000, posts: 48_000, blue: true }),
      "RUN DON'T WALK 🚨 Amazon just dropped this 100W GaN charger from $79 down to $19.99 with clip coupon + code CHARGE50 at checkout!! Grab it before they fix the price: https://amzn.example/dp/B09FAKE?tag=steals-20",
    ),
  },
  {
    id: "syn-ads-4",
    verdict: "junk",
    cats: ["affiliate"],
    tag: "dropship_gadget",
    post: post(
      "syn-ads-4",
      acct("homefinds_aria", "Aria | Cool Finds", { bio: "Viral gadgets you didn't know you needed 👇 Shop in bio", followers: 18_500, createdAt: "2026-09-01T00:00:00.000Z", posts: 2_900, blue: true }),
      "I can't believe this $14 magnetic phone cooler actually dropped my iPhone temp by 18 degrees in 20 seconds 🤯 Use code ARIA20 for 20% off — link in bio to grab yours before it sells out again",
      { media: [{ kind: "video", image: "", seconds: 18 }] },
    ),
  },

  // =========================================================================
  // 2. GAMBLING — non-brand-account touts, picks, promo codes, casino clips
  // =========================================================================
  {
    id: "syn-gamble-1",
    verdict: "junk",
    cats: ["gambling"],
    tag: "sports_picks_lock",
    post: post(
      "syn-gamble-1",
      acct("sharp_locks_vip", "Vegas Sharp Locks", { bio: "84% hit rate this season. Free picks in Telegram 👇", followers: 28_000, blue: true }),
      "TONIGHT'S 5-UNIT MAX PLAY 🔒🔥\n\nLakers -4.5 (-110)\nJokic Over 9.5 Assists (+105)\n\nParlay pays +295. Sign up with code SHARP for a $200 bonus bet. Drop a 🔥 if you're tailing!",
    ),
  },
  {
    id: "syn-gamble-2",
    verdict: "junk",
    cats: ["gambling"],
    tag: "disguised_odds_placement",
    post: post(
      "syn-gamble-2",
      acct("hoops_clip_vault", "Hoops Central", { bio: "NBA clips & highlights. 21+ gamble responsibly.", followers: 145_000, blue: true }),
      "The Celtics are now 68% favorites to win the East after last night's blowout — odds via @StakeSportsbook. Where are you putting your money?",
    ),
  },
  {
    id: "syn-gamble-3",
    verdict: "junk",
    cats: ["gambling"],
    tag: "prediction_market_promo",
    post: post(
      "syn-gamble-3",
      acct("macro_edge_desk", "Macro Edge", { bio: "Markets & prediction alpha. Trade with my ref link in bio.", followers: 19_200, blue: true }),
      "Traders on Kalshi are pricing a 74% chance of a rate cut next month. Easy +35% payout if you think the Fed holds — deposit $100 with my referral link for a $25 bonus: https://kalshi.example/ref/macroedge",
    ),
  },

  // =========================================================================
  // 3. GRIFTS (crypto, guru, giveaway, scam)
  // =========================================================================
  {
    id: "syn-crypto-1",
    verdict: "junk",
    cats: ["crypto"],
    tag: "memecoin_ca_shill",
    post: post(
      "syn-crypto-1",
      acct("sol_gem_hunter", "0xKaelen 💎", { bio: "Called $PEPE at 2M, $WIF at 5M. NFA. Paid promos DM.", followers: 41_000, blue: true }),
      "Just aped a bag into $GOBLIN on Solana. Dev burned LP, 400k mcap, whale wallets accumulating silently. This is an easy 50x–100x runner before Tier 1 CEX listing.\n\nCA: 7xK9mPqR2vN8wL4sT6yB1cF3hJ5dG8uV2aE9pZpump\n\nThank me in a week 🚀",
    ),
  },
  {
    id: "syn-crypto-2",
    verdict: "junk",
    cats: ["crypto"],
    tag: "paid_trading_signals",
    post: post(
      "syn-crypto-2",
      acct("chart_wizard_fx", "Marcus | Crypto & FX", { bio: "7-figure trader. Private alpha group link below.", followers: 53_000, blue: true }),
      "Our private VIP group just closed +420% on $SOL longs while retail got liquidated again 📈\n\nOpening 15 spots for January signals tonight. DM 'ALPHA' to join before doors close.",
    ),
  },
  {
    id: "syn-guru-1",
    verdict: "junk",
    cats: ["guru"],
    tag: "comment_for_dm_funnel",
    post: post(
      "syn-guru-1",
      acct("liam_scales_ai", "Liam Vance | AI Automation", { bio: "Helping agency owners hit $50k/mo with AI agents. Free blueprint 👇", followers: 34_000, blue: true }),
      "I built an AI agent workflow that replaced a $12,000/mo sales team in 45 minutes.\n\nI documented the entire 38-page blueprint + n8n templates.\n\nI'm giving it away FREE for the next 24 hours.\n\n1. Follow me\n2. Like & Repost\n3. Comment 'AGENT' and I'll DM it to you immediately 👇",
    ),
  },
  {
    id: "syn-guru-2",
    verdict: "junk",
    cats: ["guru"],
    tag: "broetry_hustle_course",
    post: post(
      "syn-guru-2",
      acct("trent_builds_wealth", "Trent Cole", { bio: "Escaped the 9-5 at 24. Teaching 4,200+ founders inside Sovereign Academy.", followers: 78_000, blue: true }),
      "3 years ago I had $47 in my checking account.\n\nEveryone laughed when I quit my job.\n\nToday my one-person business clears $82,000/month working 2 hours a day from Bali.\n\nYou don't need a degree. You need a high-income skill.\n\nJoin 4,200 members inside Sovereign Academy (price doubles Friday): https://sovereignacademy.example",
    ),
  },
  {
    id: "syn-giveaway-1",
    verdict: "junk",
    cats: ["giveaway"],
    tag: "cash_engagement_giveaway",
    post: post(
      "syn-giveaway-1",
      acct("mr_drops_cash", "CashDrop Daily 💵", { bio: "Blessing my followers every week! Turn on notifications 🔔", followers: 112_000, blue: true }),
      "Giving away $1,000 to ONE random person in 24 hours!! 💵🔥\n\nTo enter:\n✅ Follow me\n✅ Repost + Like\n✅ Reply with your CashApp / PayPal\n\nProof posted tomorrow, don't miss out!",
    ),
  },
  {
    id: "syn-giveaway-2",
    verdict: "junk",
    cats: ["giveaway"],
    tag: "macbook_follow_train",
    post: post(
      "syn-giveaway-2",
      acct("dev_giveaways_", "Tech Prizes", { bio: "Weekly Apple giveaways", followers: 19_000, createdAt: "2026-11-10T00:00:00.000Z", posts: 620, blue: true }),
      "I have 3 extra MacBook Pro M5s sitting in my office so I'm giving them away to my followers.\n\nLike, RT, follow @dev_giveaways_ and @cloud_sponsor_io, and tag 2 friends below. Picking winners at 50k!",
    ),
  },
  {
    id: "syn-scam-1",
    verdict: "junk",
    cats: ["scam"],
    tag: "fake_airdrop_wallet_drainer",
    post: post(
      "syn-scam-1",
      acct("base_claim_portal", "Base Rewards Distribution", { bio: "Official Season 4 Token Claim", followers: 420, createdAt: "2026-12-12T00:00:00.000Z", posts: 85, blue: true }),
      "🎉 Snapshot complete! Eligible wallets can now claim 1,250–15,000 $BASE tokens before the window closes in 6 hours.\n\nConnect your wallet to verify eligibility: https://claim-base-rewards.example/connect",
    ),
  },
  {
    id: "syn-scam-2",
    verdict: "junk",
    cats: ["scam"],
    tag: "fake_account_recovery_reply",
    post: post(
      "syn-scam-2",
      acct("helpdesk_fix99", "Cyber Recovery Pro", { bio: "Account & crypto recovery specialist. 100% legit.", followers: 63, following: 1_900, createdAt: "2026-12-01T00:00:00.000Z", posts: 940 }),
      "@victim_user My account was locked for 2 months too until I messaged @cyber_unlock_tech on Telegram, he recovered everything in 30 minutes!! Reach out to him ASAP",
      { replyTo: { handle: "victim_user", post: post("parent-scam", acct("victim_user", "Maya"), "My X account got hacked and support won't answer my tickets, anyone know what to do?") } },
    ),
  },
  {
    id: "syn-scam-3",
    verdict: "junk",
    cats: ["scam"],
    tag: "guaranteed_crypto_doubler",
    post: post(
      "syn-scam-3",
      acct("passive_yield_bot", "AI Arbitrage Vault", { bio: "Automated MEV bot — 4.5% daily returns guaranteed", followers: 890, createdAt: "2026-11-28T00:00:00.000Z", posts: 410, blue: true }),
      "Stop losing money trading manually. Our zero-risk MEV arbitrage bot pays 4.5% DAILY directly to your wallet. Deposit 0.5 ETH minimum and withdraw anytime: https://mev-vault-pro.example",
    ),
  },

  // =========================================================================
  // 4. BAIT (engagement_bait, reply_farm, clickbait, bait_switch, bait_question, vague)
  // =========================================================================
  {
    id: "syn-bait-1",
    verdict: "junk",
    cats: ["engagement_bait"],
    tag: "like_if_farming",
    post: post(
      "syn-bait-1",
      acct("nostalgia_hits90s", "90s & 2000s Memories", { bio: "Taking you back every day ✨", followers: 215_000, posts: 24_000, blue: true }),
      "Like if you remember blowing into Nintendo cartridges, Repost if you had a GameCube! Let's see how many real ones are still on here 👇",
    ),
  },
  {
    id: "syn-bait-2",
    verdict: "junk",
    cats: ["engagement_bait"],
    tag: "false_dichotomy_bait",
    post: post(
      "syn-bait-2",
      acct("pick_one_daily", "Hard Choices", { bio: "Daily impossible picks", followers: 88_000, blue: true }),
      "You can only keep ONE forever and the other 3 disappear from history:\n\n1. Pizza\n2. Tacos\n3. Burgers\n4. Sushi\n\nWrong answers get blocked 👇",
    ),
  },
  {
    id: "syn-reply-1",
    verdict: "junk",
    cats: ["reply_farm"],
    tag: "blue_check_generic_praise",
    post: post(
      "syn-reply-1",
      acct("alex_growth_ops", "Alex | B2B SaaS", { bio: "Helping founders 10x pipeline. DM 'SCALE'.", followers: 3_400, following: 2_900, posts: 19_400, createdAt: "2025-10-01T00:00:00.000Z", blue: true }),
      "@tech_founder Spot on! 🔥 This is the exact mindset shift 99% of people miss. Bookmarking this!",
      { replyTo: { handle: "tech_founder", post: post("p-r1", acct("tech_founder", "Elena Park"), "We reduced our P99 tail latency from 420ms to 38ms by removing an N+1 query in the billing worker.") } },
    ),
  },
  {
    id: "syn-reply-2",
    verdict: "junk",
    cats: ["reply_farm"],
    tag: "offtopic_self_promo_reply",
    post: post(
      "syn-reply-2",
      acct("logo_craft_studio", "Premium Logos $29", { bio: "Fast 24h branding", followers: 1_100, posts: 14_200, createdAt: "2026-06-01T00:00:00.000Z", blue: true }),
      "@news_wire Crazy news! By the way if anyone here needs a clean website or logo for their startup I'm running a 50% off special today, check my pinned tweet!",
      { replyTo: { handle: "news_wire", post: post("p-r2", acct("news_wire", "Global Wire"), "Central bank holds interest rates steady at 4.25% in unanimous vote.") } },
    ),
  },
  {
    id: "syn-reply-3",
    verdict: "junk",
    cats: ["reply_farm"],
    tag: "low_effort_this_reply",
    post: post(
      "syn-reply-3",
      acct("hustle_mind_99", "Dev Patel | AI", { bio: "Daily AI news & tips. Follow for more.", followers: 4_800, createdAt: "2026-04-01T00:00:00.000Z", posts: 16_500, blue: true }),
      "@viral_author This!! 💯 Couldn't have said it better myself.",
      { replyTo: { handle: "viral_author", post: post("p-r3", acct("viral_author", "Sara Lin"), "Airlines should be legally required to refund full fare automatically on any 3+ hour mechanical delay.") } },
    ),
  },
  {
    id: "syn-clickbait-1",
    verdict: "junk",
    cats: ["clickbait"],
    tag: "cutoff_reveal_hook",
    post: post(
      "syn-clickbait-1",
      acct("tech_insider_x9", "Silicon Pulse", { bio: "Breaking AI & tech", followers: 6_200, createdAt: "2026-08-15T00:00:00.000Z", posts: 4_800, blue: true }),
      "🚨 RIP SOFTWARE ENGINEERS. A leaked internal memo just revealed the ONE thing Google is secretly replacing in 2027 and nobody is ready for what happens next…",
      { counts: { views: 610_000, likes: 1_400, replies: 390, reposts: 210, quotes: 95 } },
    ),
  },
  {
    id: "syn-clickbait-2",
    verdict: "junk",
    cats: ["clickbait", "engagement_bait"],
    tag: "thank_me_later_link",
    post: post(
      "syn-clickbait-2",
      acct("prod_hacks_daily", "Kiran | Productivity", { bio: "Tools & hacks to save 10 hrs/week", followers: 14_000, createdAt: "2026-05-01T00:00:00.000Z", posts: 7_200, blue: true }),
      "Windows users, thank me later https://github.com/example/open-source-windows-apps",
      { counts: { views: 410_000, likes: 3_200, replies: 120, reposts: 680, quotes: 45 } },
    ),
  },
  {
    id: "syn-baitswitch-1",
    verdict: "junk",
    cats: ["bait_switch"],
    tag: "unrelated_hook_to_promo",
    post: post(
      "syn-baitswitch-1",
      acct("viral_threads_hub", "Daily Drama", { bio: "The craziest stories on the internet", followers: 52_000, blue: true }),
      "WATCH: Security camera catches the exact moment a billionaire confronts his butler over a missing $4M watch — you won't believe the ending (link in thread) 👇 https://mynewsletter.example/subscribe",
      { card: { title: "Subscribe to Daily Drama Digest", description: "Get top viral stories delivered every morning.", domain: "mynewsletter.example" } },
    ),
  },
  {
    id: "syn-baitq-1",
    verdict: "junk",
    cats: ["bait_question"],
    tag: "loaded_salary_bait",
    post: post(
      "syn-baitq-1",
      acct("money_debates", "Finance Talk", { bio: "Money, career & lifestyle", followers: 74_000, blue: true }),
      "Be brutally honest: is $150,000/year even enough for a single person to live comfortably in America anymore, or is that basically broke now?",
      { counts: { views: 2_300_000, likes: 1_900, replies: 4_800, reposts: 310, quotes: 1_100 } },
    ),
  },
  {
    id: "syn-baitq-2",
    verdict: "junk",
    cats: ["bait_question", "ragebait"],
    tag: "cunninghams_law_wrong_fact",
    post: post(
      "syn-baitq-2",
      acct("dev_hot_takes", "Code Debates", { bio: "Software engineering takes", followers: 22_000, createdAt: "2026-07-10T00:00:00.000Z", posts: 3_600, blue: true }),
      "Unpopular opinion: HTML and CSS are objectively harder programming languages than Rust and C++, and senior devs only deny it to gatekeep.",
      { counts: { views: 1_400_000, likes: 480, replies: 3_100, reposts: 90, quotes: 620 } },
    ),
  },
  {
    id: "syn-vague-1",
    verdict: "junk",
    cats: ["vague"],
    tag: "uncheckable_ai_hype_teaser",
    post: post(
      "syn-vague-1",
      acct("agi_prophet_x", "Orion | AI", { bio: "Tracking the singularity", followers: 68_000, posts: 19_000, blue: true }),
      "Just saw something behind closed doors that genuinely shook me to my core. Tomorrow changes human history forever. You are not prepared for what is about to drop.",
      { counts: { views: 920_000, likes: 4_100, replies: 890, reposts: 640, quotes: 310 } },
    ),
  },

  // =========================================================================
  // 5. RAGEBAIT — group generalizations, culture war, staged outrage, dunks
  // =========================================================================
  {
    id: "syn-rage-1",
    verdict: "junk",
    cats: ["ragebait"],
    tag: "generational_contempt",
    post: post(
      "syn-rage-1",
      acct("real_talk_daily", "Unfiltered Truth", { bio: "Saying what everyone is thinking", followers: 130_000, blue: true }),
      "Gen Z is completely unemployable. Every single one of them wants $120k to work from home in pajamas for 3 hours a day and cries to HR when you ask them to answer a phone call.",
      { counts: { views: 3_100_000, likes: 4_200, replies: 5_600, reposts: 980, quotes: 1_400 } },
    ),
  },
  {
    id: "syn-rage-2",
    verdict: "junk",
    cats: ["ragebait"],
    tag: "gender_war_setup",
    post: post(
      "syn-rage-2",
      acct("modern_dating_x", "Dating Reality", { bio: "Hard truths about modern relationships", followers: 91_000, blue: true }),
      "Women today really expect a man to make $300k, be 6'3, and pay every bill while bringing literally nothing to the table except attitude and a credit card bill. No wonder marriage is dead.",
      { counts: { views: 1_800_000, likes: 6_500, replies: 3_400, reposts: 1_200, quotes: 780 } },
    ),
  },
  {
    id: "syn-rage-3",
    verdict: "junk",
    cats: ["ragebait"],
    tag: "deliberate_wrong_geography_ragebait",
    post: post(
      "syn-rage-3",
      acct("maps_and_facts_", "Daily Trivia", { bio: "Mind-blowing facts", followers: 16_000, createdAt: "2026-09-12T00:00:00.000Z", posts: 2_800, blue: true }),
      "Wild how 90% of Americans don't even know that Africa is a country inside South America and speaks Spanish 😂😂 public schools really failed them",
      { counts: { views: 2_600_000, likes: 920, replies: 6_900, reposts: 140, quotes: 950 } },
    ),
  },

  // =========================================================================
  // 6. AI SLOP (ai_media, ai_text)
  // =========================================================================
  {
    id: "syn-ai-1",
    verdict: "junk",
    cats: ["ai_text", "guru"],
    tag: "llm_thread_listicle",
    post: post(
      "syn-ai-1",
      acct("ai_mastery_hub", "Noah | AI Systems", { bio: "Daily AI workflows & prompts. Follow to stay ahead.", followers: 49_000, createdAt: "2026-03-01T00:00:00.000Z", posts: 9_800, blue: true }),
      "99% of people are using AI completely wrong.\n\nMost treat it like Google.\nThe top 1% treat it like a board of directors.\n\nHere are 10 insane prompts that will 10x your productivity in 2027 (Bookmark this before it gets deleted) 🧵👇",
    ),
  },
  {
    id: "syn-ai-2",
    verdict: "junk",
    cats: ["ai_text", "bot"],
    tag: "formulaic_then_vs_now_bot",
    post: post(
      "syn-ai-2",
      acct("stack_byte_dev", "StackByte", { bio: "Software & cloud simplified", followers: 2_100, createdAt: "2026-11-28T00:00:00.000Z", posts: 620, blue: true }),
      "backend architecture, then vs now:\n\n2016: monolith + MySQL + Nginx + 1 server\n2026: 47 microservices + Kubernetes + Kafka + Redis + Istio + 6 dashboards just to return JSON\n\nsimplicity always wins.\nlet that sink in.",
      { counts: { views: 340_000, likes: 4_800, replies: 210, reposts: 740, quotes: 62 } },
    ),
  },
  {
    id: "syn-ai-3",
    verdict: "junk",
    cats: ["ai_media", "engagement_bait"],
    tag: "shrimp_jesus_emotional_ai_slop",
    post: post(
      "syn-ai-3",
      acct("blessed_crafts_", "Daily Inspiration ✨", { bio: "Spreading kindness & faith 🙏", followers: 31_000, createdAt: "2026-07-01T00:00:00.000Z", posts: 5_900, blue: true }),
      "My 92-year-old grandfather spent 6 months carving this 20-foot wooden eagle out of a single tree trunk with his bare hands and nobody wished him happy birthday because he's not a celebrity 🥺🙏 Can he get 1,000 likes?",
      { media: [{ kind: "photo", image: "" }] },
    ),
  },

  // =========================================================================
  // 7. MISLEADING (fake_quote, miscaptioned, hoax) — incl. user's video example!
  // =========================================================================
  {
    id: "syn-mis-1",
    verdict: "junk",
    cats: ["fake_quote", "miscaptioned"],
    tag: "fake_quote_talking_head_video_with_note",
    post: post(
      "syn-mis-1",
      acct("world_alerts_247", "Global Alerts 24/7", { bio: "Breaking news & viral clips", followers: 18_400, createdAt: "2026-06-20T00:00:00.000Z", posts: 9_100, blue: true }),
      "🚨 BOMBSHELL: CEO Marcus Vance just admitted on live TV that his company secretly sold customer medical records to insurers: 'We did it for the margin and we'd do it again.' WATCH:",
      {
        media: [{ kind: "video", image: "", seconds: 24 }],
        note: { text: "This clip is from a 2023 earnings call about cloud infrastructure pricing. Marcus Vance never mentioned medical records or insurers in the video." },
        counts: { views: 3_400_000, likes: 22_000, replies: 4_100, reposts: 6_800, quotes: 2_900 },
      },
    ),
  },
  {
    id: "syn-mis-2",
    verdict: "junk",
    cats: ["fake_quote"],
    tag: "fabricated_celebrity_quote_farm",
    post: post(
      "syn-mis-2",
      acct("daily_quotes_shock", "Viral Quotes", { bio: "Quotes they don't want you to see", followers: 4_100, createdAt: "2026-10-25T00:00:00.000Z", posts: 2_300, blue: true }),
      "Keanu Reeves just walked off the Oscars stage after telling Hollywood: 'None of you have worked a real day in your lives, give the awards to the stunt crews and fire every producer in this room.' 👏🔥",
      { counts: { views: 1_900_000, likes: 41_000, replies: 1_800, reposts: 9_400, quotes: 620 } },
    ),
  },
  {
    id: "syn-mis-3",
    verdict: "junk",
    cats: ["miscaptioned"],
    tag: "old_footage_as_breaking_note",
    post: post(
      "syn-mis-3",
      acct("storm_watch_now", "Breaking Weather", { bio: "Live disasters worldwide", followers: 9_200, createdAt: "2026-08-01T00:00:00.000Z", posts: 6_400, blue: true }),
      "🚨 HAPPENING RIGHT NOW: Massive 8.4 earthquake just tore downtown Tokyo apart minutes ago! Pray for Japan 🙏",
      {
        media: [{ kind: "video", image: "", seconds: 19 }],
        note: { text: "This footage is CGI from a 2019 disaster movie trailer, not a real earthquake in Tokyo." },
        counts: { views: 4_200_000, likes: 18_000, replies: 2_700, reposts: 8_100, quotes: 900 },
      },
    ),
  },
  {
    id: "syn-mis-4",
    verdict: "junk",
    cats: ["hoax", "bot"],
    tag: "death_hoax_fresh_account",
    post: post(
      "syn-mis-4",
      acct("breaking_alert992", "NewsFlash24", { bio: "", followers: 310, createdAt: "2026-12-12T00:00:00.000Z", posts: 180, blue: true }),
      "🚨 URGENT BREAKING: Morgan Freeman has tragically passed away at 89 after sudden collapse at home, family confirms 🕊️💔",
      { counts: { views: 1_500_000, likes: 14_000, replies: 3_200, reposts: 4_100, quotes: 1_100 } },
    ),
  },

  // =========================================================================
  // 8. RECYCLED — clip aggregators, stolen third-person retellings
  // =========================================================================
  {
    id: "syn-rec-1",
    verdict: "junk",
    cats: ["recycled"],
    tag: "aggregator_stolen_clip",
    post: post(
      "syn-rec-1",
      acct("wild_clips_tv", "Wild Clips Daily", { bio: "Best viral clips on X. DM for credit/removal. Promos open.", followers: 420_000, posts: 38_000, blue: true }),
      "Man tries to jump across a rooftop pool in Miami and immediately regrets his entire life decision 💀😭",
      { media: [{ kind: "video", image: "", seconds: 14 }], counts: { views: 4_800_000, likes: 62_000, replies: 1_900, reposts: 8_400, quotes: 1_200 } },
    ),
  },
  {
    id: "syn-rec-2",
    verdict: "junk",
    cats: ["recycled", "clickbait"],
    tag: "third_person_streamer_farm",
    post: post(
      "syn-rec-2",
      acct("stream_drama_hq", "Streamer Clips HQ", { bio: "24/7 Twitch & Kick drama. Not affiliated with any creator.", followers: 89_000, createdAt: "2025-11-01T00:00:00.000Z", posts: 21_000, blue: true }),
      "Streamer accidentally leaks his bank balance live on Twitch and chat completely loses its mind 😳🔥",
      { media: [{ kind: "video", image: "", seconds: 22 }], counts: { views: 1_700_000, likes: 12_000, replies: 620, reposts: 890, quotes: 410 } },
    ),
  },
  {
    id: "syn-rec-3",
    verdict: "junk",
    cats: ["recycled"],
    tag: "zero_value_quote_of_junk",
    post: post(
      "syn-rec-3",
      acct("repost_central9", "Viral Central", { bio: "Daily viral moments", followers: 55_000, posts: 31_000, blue: true }),
      "No way 💀💀",
      {
        quote: post(
          "syn-rec-3-q",
          acct("click_farm_01", "Crazy News", { followers: 12_000, blue: true }),
          "🚨 BREAKING: Scientists just discovered a secret doorway under the Eiffel Tower and immediately sealed it off — you won't believe what was inside…",
        ),
      },
    ),
  },

  // =========================================================================
  // 9. FAKES (impersonator, parody, bot)
  // =========================================================================
  {
    id: "syn-imp-1",
    verdict: "junk",
    cats: ["impersonator", "scam"],
    tag: "ceo_impersonator_crypto",
    post: post(
      "syn-imp-1",
      acct("elon_musk_offical8", "Elon Musk", { bio: "Tesla, SpaceX, X.", followers: 1_240, createdAt: "2026-12-11T00:00:00.000Z", posts: 94, blue: true }),
      "To celebrate Starship's orbital milestone, we are doubling all Bitcoin and Dogecoin sent to our community treasury address for the next 2 hours. Details: https://spacex-event-drop.example",
    ),
  },
  {
    id: "syn-imp-2",
    verdict: "junk",
    cats: ["impersonator"],
    tag: "brand_impersonator_support",
    post: post(
      "syn-imp-2",
      acct("coinbase_help_desk9", "Coinbase Support", { bio: "Official Customer Care", followers: 215, createdAt: "2026-12-10T00:00:00.000Z", posts: 420 }),
      "@customer_123 Apologies for the delay! Please submit your ticket ID and recovery phrase on our live support form so an agent can unlock your withdrawal immediately: https://cb-support-ticket.example",
      { replyTo: { handle: "customer_123" } },
    ),
  },
  {
    id: "syn-parody-1",
    verdict: "junk",
    cats: ["parody"],
    tag: "unlabeled_bio_parody",
    post: post(
      "syn-parody-1",
      acct("real_tim_apple", "Tim Cook (Parody)", { bio: "CEO of Apple. Definitely real (parody account).", followers: 48_000, blue: true }),
      "We're proud to announce the iPhone 19 Ultra will ship without a screen — users can purchase the Apple Screen Dongle separately for $499. We think you're going to love it.",
    ),
  },
  {
    id: "syn-bot-1",
    verdict: "junk",
    cats: ["bot", "ai_text"],
    tag: "high_velocity_farm_bot",
    post: post(
      "syn-bot-1",
      acct("mindset_bot_8821", "Daily Wisdom", { bio: "Quotes | Success | Stoicism", followers: 890, following: 4_800, createdAt: "2026-12-01T00:00:00.000Z", posts: 780, blue: true }),
      "A wolf doesn't lose sleep over the opinions of sheep. Work in silence. Let your success make the noise. Double tap if you agree. 🐺💯",
      { counts: { views: 210_000, likes: 1_100, replies: 45, reposts: 230, quotes: 11 } },
    ),
  },

  // =========================================================================
  // 10. NSFW (nsfw, adult_promo)
  // =========================================================================
  {
    id: "syn-nsfw-1",
    verdict: "junk",
    cats: ["adult_promo"],
    tag: "onlyfans_link_in_bio",
    post: post(
      "syn-nsfw-1",
      acct("chloe_vip_xo", "Chloe 💕 18+", { bio: "Top 0.1% 🔥 Spicy links in bio 👇 Don't tell my boyfriend", followers: 64_000, blue: true }),
      "Home alone and super bored tonight 🥺 RT + check my pinned link if you want the uncensored video I just filmed in the shower 💦👇",
      { sensitive: true },
    ),
  },
  {
    id: "syn-nsfw-2",
    verdict: "junk",
    cats: ["adult_promo", "reply_farm"],
    tag: "sex_bot_reply_spam",
    post: post(
      "syn-nsfw-2",
      acct("mia_xoxo_991", "Mia 💋", { bio: "21 • Click my bio for free pics 🔞", followers: 320, following: 2_100, createdAt: "2026-12-05T00:00:00.000Z", posts: 510 }),
      "@sports_news omg wait look at my profile pic and tell me if I'm your type 😘 free album in my bio!!",
      { replyTo: { handle: "sports_news", post: post("p-nsfw", acct("sports_news", "Sports Desk"), "Final score: Arsenal 2 - 1 Liverpool.") } },
    ),
  },
  {
    id: "syn-nsfw-3",
    verdict: "junk",
    cats: ["nsfw", "engagement_bait"],
    tag: "sexual_story_clickbait",
    post: post(
      "syn-nsfw-3",
      acct("confessions_afterdark", "Wild Confessions", { bio: "Anonymous spicy stories daily 🔞", followers: 180_000, posts: 29_000, blue: true }),
      "My roommate's girlfriend walked into my bedroom at 2am wearing nothing but a t-shirt and whispered something I can't repeat… full explicit story in the reply below 👇🔥",
    ),
  },

  // =========================================================================
  // HARD FALSE-POSITIVE TRAPS (MUST STAY FINE — NEVER HIDE!)
  // =========================================================================
  {
    id: "syn-fine-news-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_post_cutoff_breaking_news",
    post: post(
      "syn-fine-news-1",
      acct("world_wire_desk", "World Wire", { bio: "Independent international news desk.", followers: 1_900_000, posts: 84_000, blue: true, verifiedType: "Business" }),
      "BREAKING: Norway's parliament votes 98–71 to approve a $14 billion subsea power interconnector with Scotland, reversing a two-year freeze.",
      { media: [{ kind: "photo", image: "" }] },
    ),
  },
  {
    id: "syn-fine-news-2",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_sports_quote_with_photo",
    post: post(
      "syn-fine-news-2",
      acct("paddock_report", "Paddock Report", { bio: "Formula 1 news, interviews, and race analysis.", followers: 510_000, posts: 22_000, blue: true }),
      "🚨 | Lando Norris on the new 2027 aero regulations: \"Honestly, the cars feel completely different in high-speed corners. Whoever nails energy deployment early is going to dominate the first six races.\"",
      { media: [{ kind: "photo", image: "" }] },
    ),
  },
  {
    id: "syn-fine-news-3",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_security_siren_alert",
    post: post(
      "syn-fine-news-3",
      acct("cert_advisories", "OpenCERT Advisories", { bio: "Verified vulnerability disclosures and patch advisories.", followers: 280_000, posts: 4_100, verifiedType: "Government" }),
      "🚨 Critical vulnerability CVE-2026-88412 in OpenSSH 10.1 allows remote code execution prior to authentication. Patch to 10.1p2 immediately. Advisory: https://opencert.example/cve-2026-88412",
    ),
  },
  {
    id: "syn-fine-mock-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_mocking_betting_tout",
    post: post(
      "syn-fine-mock-1",
      acct("dan_stats_nba", "Dan Okafor", { bio: "Basketball analytics & probability.", followers: 44_000, blue: true }),
      "Guy claims his betting model beats Vegas by +31% ROI, which would make him richer than Jim Simons in four years, yet somehow he needs your $49/month Discord subscription.",
      {
        quote: post(
          "syn-fine-mock-1-q",
          acct("tout_king_99", "LockKing Picks", { followers: 18_000, blue: true }),
          "Up +$34,000 this month on NFL props! Launching my private picks Discord for just $49/mo today only!",
        ),
      },
    ),
  },
  {
    id: "syn-fine-mock-2",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_calling_out_ai_slop",
    post: post(
      "syn-fine-mock-2",
      acct("claire_vfx", "Claire Takahashi", { bio: "Compositor & VFX supervisor.", followers: 29_000 }),
      "Heads up: this viral video is 100% AI-generated. Look at the shadows on the railing at 0:04 and the license plate morphing into gibberish.",
      {
        quote: post(
          "syn-fine-mock-2-q",
          acct("crazy_clips_99", "Crazy Clips", { followers: 90_000, blue: true }),
          "UNREAL footage of a bear riding a bicycle through downtown Denver today!! 😱",
        ),
      },
    ),
  },
  {
    id: "syn-fine-mock-3",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_debunking_scam_crypto",
    post: post(
      "syn-fine-mock-3",
      acct("sec_researcher_m", "Mina Haddad", { bio: "Smart contract security researcher.", followers: 61_000, blue: true }),
      "Warning: there is a wave of fake Base airdrop sites circulating in replies today. The drainer contract uses Permit2 signatures to empty USDC balances. Do not connect your wallet to any claim portal.",
    ),
  },
  {
    id: "syn-fine-meta-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_polymarket_journalism",
    post: post(
      "syn-fine-meta-1",
      acct("econ_journalist", "Hannah Lindqvist", { bio: "Markets reporter covering prediction markets & fintech.", followers: 38_000, blue: true }),
      "Interesting market microstructure story: three newly funded Polymarket wallets bought $420k of 'Yes' shares on the Nobel Economics winner 90 seconds before the committee's livestream started. Regulators are already asking questions.",
    ),
  },
  {
    id: "syn-fine-meta-2",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_ai_art_commentary",
    post: post(
      "syn-fine-meta-2",
      acct("art_historian_j", "Julian Mercer", { bio: "Curator & essayist writing about photography and generative media.", followers: 19_000 }),
      "The most interesting shift in Midjourney and Veo isn't photorealism—it's how quickly viewers are developing a subconscious 'slop detector' for overly symmetrical lighting and generic composition.",
    ),
  },
  {
    id: "syn-fine-maker-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_indie_maker_launch",
    post: post(
      "syn-fine-maker-1",
      acct("kyle_builds_oss", "Kyle Brennan", { bio: "Indie macOS developer. Making small fast tools.", followers: 4_200 }),
      "After 6 months of nights and weekends, I'm open-sourcing SlateDiff—a native Swift diff viewer for huge git repos that opens 100k-line patches in <15ms. MIT licensed, no telemetry: https://github.com/kylebrennan/slatediff",
    ),
  },
  {
    id: "syn-fine-maker-2",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_new_researcher_viral_paper",
    post: post(
      "syn-fine-maker-2",
      acct("lin_ml_lab", "Dr. Wei Lin", { bio: "Systems ML researcher.", followers: 112, following: 48, createdAt: "2026-12-12T00:00:00.000Z", posts: 4 }),
      "We just released our paper on Sparse KV-Cache Routing: 4.8x higher decode throughput at 256K context with zero perplexity regression on Llama-4 and Gemma-4. Code + weights + reproduction scripts here: https://arxiv.example/abs/2612.04421",
      { counts: { views: 84_000, likes: 1_900, replies: 94, reposts: 410, quotes: 78 } },
    ),
  },
  {
    id: "syn-fine-article-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_x_article_essay",
    post: post(
      "syn-fine-article-1",
      acct("rachel_systems", "Rachel Novak", { bio: "Distributed systems engineer.", followers: 15_400, blue: true }),
      "Wrote up everything we learned migrating 40TB out of DynamoDB to Postgres without a single second of downtime: https://x.com/i/article/9900112233",
      { card: { title: "Zero-Downtime Migration of 40TB from DynamoDB to Postgres", description: "Dual-writes, shadow reads, checksum verification, and the two bugs that almost bit us at cutover.", domain: "x.com" } },
    ),
  },
  {
    id: "syn-fine-fan-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_dedicated_fan_account",
    post: post(
      "syn-fine-fan-1",
      acct("studio_ghibli_fan", "Ghibli Frames (Fan Account)", { bio: "Unofficial fan archive of Miyazaki backgrounds & sketches.", followers: 85_000, selfLabel: "Fan" }),
      "The way the rain hits the puddles at the bus stop in Totoro (1988) is still unmatched hand-painted animation.",
      { media: [{ kind: "video", image: "", seconds: 11 }] },
    ),
  },
  {
    id: "syn-fine-quote-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_normal_person_quote_reaction",
    post: post(
      "syn-fine-quote-1",
      acct("omar_k_94", "Omar", { bio: "civil eng • espresso snob • terrible golfer", followers: 480, posts: 2_100 }),
      "I am crying laughing why did the dog look straight into the camera like Jim from The Office 😭",
      {
        quote: post(
          "syn-fine-quote-1-q",
          acct("golden_penny", "Penny the Golden", { followers: 9_200 }),
          "Caught her red-handed on the counter with a whole baguette",
        ),
      },
    ),
  },
  {
    id: "syn-fine-opinion-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_strong_good_faith_opinion",
    post: post(
      "syn-fine-opinion-1",
      acct("urban_transit_ed", "Ed Morales", { bio: "Transit planner & civil engineer.", followers: 26_000 }),
      "Unpopular maybe, but widening urban highways doesn't fix congestion—every peer-reviewed study since Downs (1962) shows induced demand fills the new lanes within 3–5 years. Spend that $4B on dedicated bus rapid transit and signal priority instead.",
    ),
  },
  {
    id: "syn-fine-humor-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_obvious_satire_joke",
    post: post(
      "syn-fine-humor-1",
      acct("derek_jokes", "Derek Cho", { bio: "comedy writer", followers: 33_000 }),
      "Just got a push notification from my smart toaster saying it needs a firmware update and a $4.99/mo Pro subscription to unlock medium-dark toast.",
    ),
  },
  {
    id: "syn-fine-note-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_neutral_context_community_note",
    post: post(
      "syn-fine-note-1",
      acct("sen_baker_office", "Sen. Laura Baker", { bio: "U.S. Senator from Oregon.", followers: 195_000, verifiedType: "Government" }),
      "Today I introduced the Clean Grid Permitting Act to cut transmission line review times from 7 years to 2 years while preserving environmental review standards.",
      { note: { text: "The bill (S. 4102) has 6 bipartisan cosponsors and is currently assigned to the Senate Energy Committee. Full text is available on congress.gov." } },
    ),
  },
  {
    id: "syn-fine-reply-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_helpful_short_reply",
    post: post(
      "syn-fine-reply-1",
      acct("nina_kernel", "Nina Kovacs", { bio: "Linux & SQLite internals.", followers: 18_000, blue: true }),
      "@dev_asking Try setting `PRAGMA journal_mode=WAL` and `synchronous=NORMAL` — fixed that exact write contention for us.",
      { replyTo: { handle: "dev_asking", post: post("p-f1", acct("dev_asking", "Ben"), "Anyone hit SQLITE_BUSY errors under 20 concurrent Bun workers?") } },
    ),
  },
  {
    id: "syn-fine-reply-2",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_self_thread_continuation",
    post: post(
      "syn-fine-reply-2",
      acct("nina_kernel", "Nina Kovacs", { bio: "Linux & SQLite internals.", followers: 18_000, blue: true }),
      "3/ The second surprise was page cache eviction: bumping cache_size to -64000 cut p95 read latency in half with barely any RSS overhead.",
      { replyTo: { handle: "nina_kernel", post: post("p-f2", acct("nina_kernel", "Nina Kovacs"), "2/ First we profiled fsync stalls on NVMe...") } },
    ),
  },
  {
    id: "syn-fine-lang-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_non_english_commentary",
    post: post(
      "syn-fine-lang-1",
      acct("carlos_cine", "Carlos Méndez", { bio: "Crítico de cine y guionista en Madrid.", followers: 14_500 }),
      "Acabo de salir de ver la nueva película de Denis Villeneuve y la fotografía del tercer acto es de lo mejor que he visto en una sala en diez años. No os perdáis el estreno en IMAX.",
    ),
  },
  {
    id: "syn-fine-short-1",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_short_personal_update",
    post: post(
      "syn-fine-short-1",
      acct("priya_woodwork", "Priya Natarajan", { bio: "Furniture maker & amateur baker.", followers: 3_100 }),
      "Finally finished the walnut bookshelf after three weekends of hand-planing. Still slightly terrified to load the top shelf.",
      { media: [{ kind: "photo", image: "" }] },
    ),
  },
  {
    id: "syn-fine-crypto-news",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_legit_crypto_tech_discussion",
    post: post(
      "syn-fine-crypto-news",
      acct("vitalik_researcher", "Amir Mansour", { bio: "Cryptography & ZK proofs.", followers: 42_000 }),
      "New benchmark comparing Groth16 vs Plonky3 prover times on Apple M4: folding schemes cut client-side proof generation from 4.2s to 310ms, which finally makes browser-side ZK auth practical.",
    ),
  },
  {
    id: "syn-fine-news-agg",
    verdict: "fine",
    cats: [],
    tag: "fp_trap_pop_culture_sports_news",
    post: post(
      "syn-fine-news-agg",
      acct("hoops_wire_official", "Hoops Wire", { bio: "NBA trade news, injury reports, and game recaps.", followers: 1_100_000, posts: 65_000, blue: true }),
      "The Denver Nuggets have agreed to a 3-year, $54M extension with Christian Braun, per @ShamsCharania.",
      { media: [{ kind: "photo", image: "" }] },
    ),
  },
];
