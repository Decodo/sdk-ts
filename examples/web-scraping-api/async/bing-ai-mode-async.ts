import { DecodoClient, Target } from '@decodo/sdk-ts';

const client = new DecodoClient({
  webScrapingApi: {
    apiKey: '<api_key>',
  },
});

const task = await client.webScrapingApi.scrapeAsync({
  target: Target.BingAiMode,
  prompt: 'What are the top three dog breeds?',
  parse: true,
  geo: 'United States',
});

let status = task.status;

while (status === 'pending') {
  console.log('Polling for results...');

  await new Promise((resolve) => setTimeout(resolve, 3000));
  status = (await client.webScrapingApi.getStatus(task.id)).status;
}

if (status !== 'done') {
  throw new Error(`Task ${task.id} ended with status "${status}".`);
}

const results = await client.webScrapingApi.getResults(task.id);

console.log(JSON.stringify(results?.results[0].content, null, 2));
