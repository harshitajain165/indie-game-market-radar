// Apify SDK - toolkit for building Apify Actors (Read more at https://docs.apify.com/sdk/js/)
import { Actor } from 'apify';

// Crawlee - web scraping and browser automation library (Read more at https://crawlee.dev)
import { CheerioCrawler, Dataset } from 'crawlee';

// The init() call configures the Actor for its environment. It's recommended to start every Actor with an init()
await Actor.init();

// Structure of input is defined in input_schema.json
const {
  startUrls = [{ url: 'https://store.steampowered.com/app/367520' }],
  maxRequestsPerCrawl = 100,
  extractOnlyGamePages = false,
  minPrice = null,
  maxPrice = null,
  platforms = ['all'],
  tags = [],
} = (await Actor.getInput()) ?? {};

// Normalize startUrls to handle both string and object formats
const normalizedStartUrls = startUrls.map((url) => (typeof url === 'string' ? { url } : url));

// Proxy configuration to rotate IP addresses and prevent blocking (https://docs.apify.com/platform/proxy)
// For free tier/local development, runs without proxy (which is fine for most use cases)
// Proxy is only used when running on Apify platform with proxy access enabled
let proxyConfiguration = undefined;

// Only create proxy configuration if we're on Apify platform (not local development)
// This avoids warnings when running locally without proxy access
if (process.env.APIFY_ACTOR_ID || process.env.APIFY_CONTAINER_URL) {
  try {
    proxyConfiguration = await Actor.createProxyConfiguration();
  } catch (error) {
    // Continue without proxy - expected for free tier
    proxyConfiguration = undefined;
  }
}

/**
 * Detects the platform from a URL
 */
function detectPlatform(url) {
  if (!url) return 'unknown';
  if (url.includes('itch.io')) return 'itch.io';
  if (url.includes('steampowered.com') || url.includes('steamcommunity.com')) return 'steam';
  if (url.includes('gog.com')) return 'gog';
  if (url.includes('gamejolt.com')) return 'gamejolt';
  if (url.includes('epicgames.com') || url.includes('epicgames.store')) return 'epic';
  return 'unknown';
}

/**
 * Extracts price from text and converts to number
 */
function extractPrice(priceText) {
  if (!priceText) return null;
  // Remove currency symbols and extract number
  const match = priceText.replace(/[^\d.,]/g, '').match(/([\d.,]+)/);
  if (!match) return null;
  const price = parseFloat(match[1].replace(',', ''));
  return isNaN(price) ? null : price;
}

/**
 * Extracts currency from price text
 */
function extractCurrency(priceText) {
  if (!priceText) return 'USD';
  if (priceText.includes('$') || priceText.includes('USD')) return 'USD';
  if (priceText.includes('€') || priceText.includes('EUR')) return 'EUR';
  if (priceText.includes('£') || priceText.includes('GBP')) return 'GBP';
  return 'USD';
}

/**
 * Extracts game data from itch.io
 */
function extractItchIoData($, url) {
  const title = $('.game_title, .game_title_text, h2.game_title, .game_info .title, .game_title a').first().text().trim() ||
                $('h1').first().text().trim() ||
                $('title').text().replace(' - itch.io', '').trim();

  const developer = $('.game_author, .user_name, .game_info .user_name').first().text().trim() ||
                    $('a[href*="/users/"]').first().text().trim();

  const priceText = $('.game_purchase_price, .price_value, .buy_btn .price').first().text().trim() ||
                    $('[data-price]').first().attr('data-price') ||
                    $('.game_purchase_widget .price').first().text().trim();

  const price = extractPrice(priceText);
  const currency = extractCurrency(priceText);

  // Check for free/pay what you want
  const isFree = priceText.toLowerCase().includes('free') || price === 0 || !priceText;

  const description = $('.formatted_description, .game_text, .game_info .game_text').first().text().trim() ||
                      $('.game_description').first().text().trim();

  const tags = $('.game_tag, .tag, a[href*="/games/tag-"]')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((tag) => tag && tag.length > 0);

  const ratingText = $('.game_rating, .rating_value').first().text().trim();
  const rating = ratingText ? parseFloat(ratingText.match(/[\d.]+/)?.[0]) : null;

  const screenshots = $('.screenshot_list img, .screenshot_thumb img, .game_screenshot img')
    .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
    .get()
    .filter((url) => url && !url.includes('data:image'));

  const thumbnail = $('.game_header img, .game_thumb img, .game_cover img').first().attr('src') ||
                    $('meta[property="og:image"]').attr('content');

  return {
    title,
    developer,
    publisher: developer, // itch.io typically doesn't separate publisher
    price: isFree ? 0 : price,
    currency,
    originalPrice: priceText || (isFree ? 'Free' : null),
    discount: null,
    rating,
    reviewsCount: null,
    tags: [...new Set(tags)],
    genres: [],
    releaseDate: null,
    description,
    screenshots: screenshots.slice(0, 10), // Limit to 10 screenshots
    thumbnail,
  };
}

/**
 * Extracts game data from Steam
 */
function extractSteamData($, url) {
  const title = $('.apphub_AppName, .app_name, h1.app_name, #appHubAppName').first().text().trim() ||
                $('title').text().replace(' on Steam', '').trim();

  // Try multiple selectors for developer
  let developer = $('.dev_row').filter((i, el) => $(el).text().includes('Developer')).find('a').first().text().trim();
  if (!developer) {
    developer = $('.developer_block a, .block_content a[href*="/developer/"]').first().text().trim();
  }
  if (!developer) {
    developer = $('[data-appid] .dev_row a').first().text().trim();
  }

  // Try multiple selectors for publisher
  let publisher = $('.dev_row').filter((i, el) => $(el).text().includes('Publisher')).find('a').first().text().trim();
  if (!publisher) {
    publisher = $('.publisher_block a, .block_content a[href*="/publisher/"]').first().text().trim();
  }
  if (!publisher) {
    publisher = $('.dev_row').eq(1).find('a').first().text().trim() || developer;
  }

  const priceText = $('.game_purchase_price, .discount_final_price, .price, .game_area_purchase_game_wrapper .game_purchase_price').first().text().trim() ||
                    $('.game_area_purchase_game .game_purchase_price').first().text().trim() ||
                    $('.discount_block_game_purchase_price').first().text().trim();

  const originalPriceText = $('.discount_original_price').first().text().trim();
  const discountText = $('.discount_pct').first().text().trim();
  const discount = discountText ? parseInt(discountText.replace(/-|%/g, '')) : null;

  const price = extractPrice(priceText || originalPriceText);
  const currency = extractCurrency(priceText || originalPriceText);

  const description = $('.game_description_snippet, .game_area_description').first().text().trim() ||
                      $('meta[name="description"]').attr('content');

  const tags = $('.app_tag, a.app_tag')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((tag) => tag && tag.length > 0 && !tag.includes('+'))
    .slice(0, 10);

  const genres = $('.details_block:contains("Genre") a, .game_details .block_content a[href*="/genre/"]')
    .map((_, el) => $(el).text().trim())
    .get();

  const releaseDate = $('.release_date .date, .details_block:contains("Release") .date').first().text().trim() ||
                      $('meta[itemprop="datePublished"]').attr('content');

  const ratingText = $('.game_review_summary, .user_reviews_summary_row').first().attr('data-tooltip-html') ||
                     $('.positive').first().text().trim();
  const ratingMatch = ratingText?.match(/(\d+)%/);
  const rating = ratingMatch ? parseFloat(ratingMatch[1]) / 20 : null; // Convert to 0-5 scale

  const reviewsText = $('.user_reviews_count, .responsive_hidden').first().text().trim();
  const reviewsMatch = reviewsText?.match(/([\d,]+)/);
  const reviewsCount = reviewsMatch ? parseInt(reviewsMatch[1].replace(/,/g, '')) : null;

  const screenshots = $('.highlight_strip_screenshot, .screenshot_holder img')
    .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
    .get()
    .filter((url) => url && !url.includes('data:image'))
    .map((url) => url.replace(/\.116x65\./, '.').replace(/\.1920x1080\./, '.'));

  const thumbnail = $('.game_header_image_full, .game_header_image_container img').first().attr('src') ||
                    $('meta[property="og:image"]').attr('content');

  return {
    title,
    developer,
    publisher,
    price,
    currency,
    originalPrice: priceText || originalPriceText,
    discount,
    rating,
    reviewsCount,
    tags: [...new Set(tags)],
    genres: [...new Set(genres)],
    releaseDate,
    description,
    screenshots: screenshots.slice(0, 10),
    thumbnail,
  };
}

/**
 * Extracts game data from GOG
 */
function extractGogData($, url) {
  const title = $('.productcard-basics__title, h1.productcard-basics__title').first().text().trim() ||
                $('title').text().replace(' | GOG.com', '').trim();

  const developer = $('.productcard-basics__developer, .details__content a[href*="/developer/"]').first().text().trim() ||
                    $('.productcard-basics__text a').first().text().trim();

  const publisher = $('.productcard-basics__publisher, .details__content a[href*="/publisher/"]').first().text().trim() ||
                    developer;

  const priceText = $('.product-actions-price__final-amount, .product-actions-price__base-amount').first().text().trim() ||
                    $('.productcard-basics__price').first().text().trim();

  const price = extractPrice(priceText);
  const currency = extractCurrency(priceText);

  const description = $('.description, .productcard-description').first().text().trim() ||
                      $('meta[name="description"]').attr('content');

  const tags = $('.details__content a[href*="/tag/"], .productcard-tags a')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((tag) => tag && tag.length > 0);

  const releaseDate = $('.details__content:contains("Release")').first().text().replace('Release:', '').trim() ||
                      $('meta[itemprop="datePublished"]').attr('content');

  const screenshots = $('.productcard-gallery img, .gallery img')
    .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
    .get()
    .filter((url) => url && !url.includes('data:image'));

  const thumbnail = $('.productcard-image img, .productcard-basics__image img').first().attr('src') ||
                    $('meta[property="og:image"]').attr('content');

  return {
    title,
    developer,
    publisher,
    price,
    currency,
    originalPrice: priceText,
    discount: null,
    rating: null,
    reviewsCount: null,
    tags: [...new Set(tags)],
    genres: [],
    releaseDate,
    description,
    screenshots: screenshots.slice(0, 10),
    thumbnail,
  };
}

/**
 * Extracts game data from GameJolt
 */
function extractGameJoltData($, url) {
  const title = $('.game-title, h1.game-title, .game-header h1').first().text().trim() ||
                $('title').text().replace(' | Game Jolt', '').trim();

  const developer = $('.game-author, .game-header .author, a[href*="/users/"]').first().text().trim() ||
                    $('.game-info .author').first().text().trim();

  const description = $('.game-description, .game-info .description').first().text().trim() ||
                      $('meta[name="description"]').attr('content');

  const tags = $('.game-tag, .tag, a[href*="/games/tag/"]')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((tag) => tag && tag.length > 0);

  const ratingText = $('.game-rating, .rating-value').first().text().trim();
  const rating = ratingText ? parseFloat(ratingText.match(/[\d.]+/)?.[0]) : null;

  const screenshots = $('.game-screenshot img, .screenshot img')
    .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
    .get()
    .filter((url) => url && !url.includes('data:image'));

  const thumbnail = $('.game-thumb img, .game-header img').first().attr('src') ||
                    $('meta[property="og:image"]').attr('content');

  return {
    title,
    developer,
    publisher: developer,
    price: 0, // GameJolt games are typically free
    currency: 'USD',
    originalPrice: 'Free',
    discount: null,
    rating,
    reviewsCount: null,
    tags: [...new Set(tags)],
    genres: [],
    releaseDate: null,
    description,
    screenshots: screenshots.slice(0, 10),
    thumbnail,
  };
}

/**
 * Extracts game data from Epic Games Store
 */
function extractEpicData($, url) {
  const title = $('.product-title, h1[data-testid="product-title"]').first().text().trim() ||
                $('title').text().replace(' | Epic Games Store', '').trim();

  const developer = $('.product-developer, [data-testid="product-developer"]').first().text().trim() ||
                    $('meta[property="product:brand"]').attr('content');

  const publisher = $('.product-publisher, [data-testid="product-publisher"]').first().text().trim() ||
                    developer;

  const priceText = $('.product-price, [data-testid="product-price"]').first().text().trim() ||
                    $('.purchase-price').first().text().trim();

  const price = extractPrice(priceText);
  const currency = extractCurrency(priceText);

  const description = $('.product-description, [data-testid="product-description"]').first().text().trim() ||
                      $('meta[name="description"]').attr('content');

  const tags = $('.product-tag, .tag')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((tag) => tag && tag.length > 0);

  const screenshots = $('.product-screenshot img, .screenshot img')
    .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
    .get()
    .filter((url) => url && !url.includes('data:image'));

  const thumbnail = $('.product-image img, .product-hero img').first().attr('src') ||
                    $('meta[property="og:image"]').attr('content');

  return {
    title,
    developer,
    publisher,
    price,
    currency,
    originalPrice: priceText,
    discount: null,
    rating: null,
    reviewsCount: null,
    tags: [...new Set(tags)],
    genres: [],
    releaseDate: null,
    description,
    screenshots: screenshots.slice(0, 10),
    thumbnail,
  };
}

/**
 * Main extraction function that routes to platform-specific extractors
 */
function extractGameData($, url) {
  const platform = detectPlatform(url);
  let data = { platform, url };

  try {
    switch (platform) {
      case 'itch.io':
        data = { ...data, ...extractItchIoData($, url) };
        break;
      case 'steam':
        data = { ...data, ...extractSteamData($, url) };
        break;
      case 'gog':
        data = { ...data, ...extractGogData($, url) };
        break;
      case 'gamejolt':
        data = { ...data, ...extractGameJoltData($, url) };
        break;
      case 'epic':
        data = { ...data, ...extractEpicData($, url) };
        break;
      default:
        // Fallback extraction for unknown platforms
        data.title = $('h1').first().text().trim() || $('title').text().trim();
        data.description = $('meta[name="description"]').attr('content') || '';
        break;
    }
  } catch (error) {
    Actor.log.warning(`Error extracting data from ${url}: ${error.message}`);
  }

  return data;
}

/**
 * Checks if game data passes filters
 */
function passesFilters(gameData, filters) {
  const { minPrice, maxPrice, platforms, tags } = filters;

  // Platform filter
  if (!platforms.includes('all') && !platforms.includes(gameData.platform)) {
    return false;
  }

  // Price filter
  if (minPrice !== null && (gameData.price === null || gameData.price < minPrice)) {
    return false;
  }
  if (maxPrice !== null && (gameData.price === null || gameData.price > maxPrice)) {
    return false;
  }

  // Tags filter
  if (tags.length > 0) {
    const gameTags = gameData.tags.map((t) => t.toLowerCase());
    const filterTags = tags.map((t) => t.toLowerCase());
    if (!filterTags.some((tag) => gameTags.some((gt) => gt.includes(tag)))) {
      return false;
    }
  }

  return true;
}

const crawler = new CheerioCrawler({
  proxyConfiguration,
  maxRequestsPerCrawl,
  // Add proper headers to avoid 403 errors
  requestHandlerTimeoutSecs: 60,
  additionalMimeTypes: ['text/html', 'application/xhtml+xml'],
  // Add delay between requests to avoid rate limiting
  minConcurrency: 1,
  maxConcurrency: 1,
  // Add delay between requests (in milliseconds)
  requestHandlerTimeoutSecs: 60,
  preNavigationHooks: [
    async ({ request, log }) => {
      // Add browser-like headers to avoid blocking
      request.headers = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Cache-Control': 'max-age=0',
        ...request.headers,
      };
      // Add a small delay to appear more human-like
      await new Promise((resolve) => setTimeout(resolve, 1000));
    },
  ],
  async requestHandler({ enqueueLinks, request, $, log }) {
    const platform = detectPlatform(request.loadedUrl);
    log.info(`Processing ${platform} page: ${request.loadedUrl}`);

    // Determine if this is a game detail page or listing page
    const isGamePage = platform !== 'unknown' && (
      request.loadedUrl.match(/\/app\/\d+/) || // Steam app pages
      request.loadedUrl.match(/\/games\/[^\/]+$/) || // itch.io/gamejolt game pages
      request.loadedUrl.match(/\/game\/[^\/]+$/) || // GOG game pages
      $('.apphub_AppName, .app_name, .game_title, .product-title').length > 0 // Has game title element
    );

    // Only extract and save data from game detail pages, not listing pages
    if (isGamePage) {
      // Extract game data
      const gameData = extractGameData($, request.loadedUrl);
      
      log.info(`Extracted data for ${platform}:`, {
        title: gameData.title,
        developer: gameData.developer,
        price: gameData.price,
        hasDescription: !!gameData.description,
        tagsCount: gameData.tags?.length || 0,
      });

      // Only save if we have a title and it passes filters
      if (gameData.title) {
        const passes = passesFilters(gameData, { minPrice, maxPrice, platforms, tags });
        if (passes) {
          log.info(`✅ Saving game: ${gameData.title} (${platform})`, { url: request.loadedUrl });
          await Dataset.pushData(gameData);
        } else {
          log.warning(`⚠️ Game filtered out: ${gameData.title} (${platform}) - Check filters`, {
            platform: gameData.platform,
            platformsFilter: platforms,
            price: gameData.price,
            minPrice,
            maxPrice,
          });
        }
      } else {
        log.warning(`⚠️ Skipping page - no title found: ${request.loadedUrl}`);
      }
    } else {
      log.info(`📋 Listing page detected, will enqueue game links: ${request.loadedUrl}`);
    }

    // Enqueue links to discover more game pages (from listing pages or if extractOnlyGamePages is false)
    if (!isGamePage || !extractOnlyGamePages) {
      const selector = platform === 'steam'
        ? 'a[href*="/app/"]' // Steam app links
        : platform === 'itch.io'
        ? 'a[href*="/games/"]:not([href*="/tag-"]):not([href*="/browse"])' // itch.io game links (exclude tag/browse pages)
        : platform === 'gog'
        ? 'a[href*="/game/"]' // GOG game links
        : platform === 'gamejolt'
        ? 'a[href*="/games/"]' // GameJolt game links
        : 'a[href*="/games/"], a[href*="/game/"]';
      
      const enqueued = await enqueueLinks({
        selector,
        label: 'GAME_PAGE',
        transformRequestFunction: (request) => {
          // Only enqueue if it looks like a game page URL
          if (platform === 'steam' && !request.url.match(/\/app\/\d+/)) {
            return false; // Skip non-app Steam links
          }
          return request;
        },
      });
      log.info(`🔗 Enqueued ${enqueued?.processedRequests?.length || 0} game page links from ${request.loadedUrl}`);
    }
  },
});

await crawler.run(normalizedStartUrls);

// Gracefully exit the Actor process. It's recommended to quit all Actors with an exit()
await Actor.exit();
