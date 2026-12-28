import { DecodoClient, Target } from '@decodo/sdk-ts';

const client = new DecodoClient({
  webScrapingApi: {
    apiKey: '<api_key>',
  },
});

const batch = await client.webScrapingApi.scrapeBatch({
  target: Target.BingAiMode,
  prompt: ['What is the capital of Serbia?', 'Who wrote Dune?'],
  parse: true,
});

for (const task of batch.queries ?? []) {
  let status = task.status;

  while (status === 'pending') {
    console.log(`Polling task ${task.id}...`);

    await new Promise((resolve) => setTimeout(resolve, 3000));
    status = (await client.webScrapingApi.getStatus(task.id)).status;
  }

  if (status !== 'done') {
    console.error(`Task ${task.id} ended with status "${status}".`);
    continue;
  }

  const results = await client.webScrapingApi.getResults(task.id);

  console.log(JSON.stringify(results?.results[0].content, null, 2));
}
