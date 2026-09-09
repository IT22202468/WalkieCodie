import { buildApp } from '../app.js';

async function testHealth() {
  const app = await buildApp();
  const response = await app.inject({
    method: 'GET',
    url: '/health',
  });

  console.log('Health status:', response.statusCode);
  console.log('Health body:', response.json());

  if (response.statusCode !== 200) {
    throw new Error(`Expected 200, got ${response.statusCode}`);
  }

  const data = response.json();
  if (data.status !== 'ok' || data.service !== 'walkie-codie-backend') {
    throw new Error('Unexpected health response format');
  }

  console.log('Health check test passed!');
  await app.close();
}

testHealth().catch((err) => {
  console.error('Health test failed:', err);
  process.exit(1);
});
