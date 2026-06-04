# Testing Guide

## Quick Start - Local Testing

### Option 1: Test with Apify CLI (Recommended)

1. **Install Apify CLI** (if not already installed):
   ```bash
   npm install -g apify-cli
   ```

2. **Login to Apify**:
   ```bash
   apify login
   ```
   This will open a browser for authentication. You'll get a free account with some credits.

3. **Install dependencies**:
   ```bash
   npm install
   ```

4. **Run the Actor locally**:
   ```bash
   apify run
   ```
   This will use the `INPUT.json` file automatically.

### Option 2: Test with Node.js directly (Basic testing)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Set environment variable for input**:
   ```bash
   export APIFY_INPUT_JSON='{"startUrls":[{"url":"https://itch.io/games/tag-indie"}],"maxRequestsPerCrawl":5}'
   ```

3. **Run the script**:
   ```bash
   npm start
   ```

   Or directly:
   ```bash
   node src/main.js
   ```

### Option 3: Test with Apify CLI using custom input

1. **Create a custom input file** (e.g., `test-input.json`):
   ```json
   {
     "startUrls": [
       {"url": "https://itch.io/games/tag-indie"}
     ],
     "maxRequestsPerCrawl": 5,
     "platforms": ["itch.io"]
   }
   ```

2. **Run with custom input**:
   ```bash
   apify run -i test-input.json
   ```

## What You Need

### Required:
- **Node.js** (version 20.0.0 or higher)
  - Check version: `node --version`
  - Download: https://nodejs.org/

### Optional but Recommended:
- **Apify Account** (free tier available)
  - Sign up at: https://apify.com
  - Get API token from: https://console.apify.com/account/integrations
  - Set token: `export APIFY_TOKEN=your_token_here`

## Testing Different Scenarios

### Test with a single game page:
```json
{
  "startUrls": [
    {"url": "https://store.steampowered.com/app/367520"}
  ],
  "maxRequestsPerCrawl": 1,
  "extractOnlyGamePages": true
}
```

### Test with price filter:
```json
{
  "startUrls": [
    {"url": "https://itch.io/games/tag-indie"}
  ],
  "maxRequestsPerCrawl": 20,
  "minPrice": 0,
  "maxPrice": 10
}
```

### Test with platform filter:
```json
{
  "startUrls": [
    {"url": "https://itch.io/games/tag-indie"}
  ],
  "maxRequestsPerCrawl": 10,
  "platforms": ["itch.io"]
}
```

## Viewing Results

### With Apify CLI:
Results are saved to `./apify_storage/datasets/default/` directory. You can view them:
```bash
# List all items
cat apify_storage/datasets/default/items.jsonl

# View first item (pretty printed)
head -n 1 apify_storage/datasets/default/items.jsonl | jq .
```

### Without Apify CLI:
Results are saved to `./storage/datasets/default/` directory.

## Troubleshooting

### Error: "Cannot find module 'apify'"
**Solution**: Run `npm install` to install dependencies.

### Error: "APIFY_TOKEN is not set"
**Solution**: 
- For basic testing, this is optional (proxy won't work)
- For full features, set: `export APIFY_TOKEN=your_token_here`
- Or use `apify login` which handles this automatically

### Error: "ECONNREFUSED" or network errors
**Solution**: 
- Check your internet connection
- Try reducing `maxRequestsPerCrawl` to a smaller number (like 5)
- The Actor will work without proxy, but may be slower

### No results extracted
**Solution**:
- Check that your start URLs are valid
- Try with `extractOnlyGamePages: false` to crawl listing pages
- Increase `maxRequestsPerCrawl` to crawl more pages
- Check the logs for any error messages

## Next Steps

Once local testing works:

1. **Push to Apify Platform**:
   ```bash
   apify push
   ```

2. **Run on Apify Platform**:
   - Go to https://console.apify.com
   - Find your Actor
   - Configure input and run

3. **Publish to Apify Store**:
   - Follow the guide at: https://docs.apify.com/platform/actors/publishing

