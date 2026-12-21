// Every page here belongs to a class, not to the open web. Search engines and
// AI crawlers get nothing. Link previews still work: Telegram, WhatsApp,
// iMessage, Slack and the like fetch a page to draw its card.

const PREVIEWS = /TelegramBot|WhatsApp|facebookexternalhit|Facebot|Twitterbot|Slackbot|Slack-ImgProxy|Discordbot|LinkedInBot|SkypeUriPreview|redditbot|Iframely/i;

const AI = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", "PerplexityBot", "Perplexity-User", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent", "meta-externalfetcher", "Diffbot", "cohere-ai", "cohere-training-data-crawler", "DuckAssistBot", "MistralAI-User", "YouBot", "Timpibot", "omgili", "ImagesiftBot", "AI2Bot", "PetalBot", "TikTokSpider"];
const SEARCH = ["Applebot", "Googlebot", "GoogleOther", "Storebot-Google", "bingbot", "DuckDuckBot", "YandexBot", "Baiduspider", "Slurp", "SeznamBot", "Sogou", "AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "DataForSeoBot", "BLEXBot", "ia_archiver", "archive.org_bot"];
const CRAWLERS = new RegExp([...AI, ...SEARCH].map((b) => b.replace(/[.]/g, "\\.")).join("|"), "i");

export const isCrawler = (ua: string | null) => !!ua && CRAWLERS.test(ua) && !PREVIEWS.test(ua);

// Search engines are left out here on purpose: one that can't fetch a page
// never learns not to list its address. They get a 403 with noindex instead.
export const ROBOTS_TXT = [...AI, "Google-Extended", "Applebot-Extended"].map((b) => `User-agent: ${b}`).join("\n") + "\nDisallow: /\n\nUser-agent: *\nAllow: /\n";

export function unlisted(res: Response): Response {
  const out = new Response(res.body, res);
  out.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  return out;
}
