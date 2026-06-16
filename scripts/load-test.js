import http from 'k6/http';
import { check, sleep, fail } from 'k6';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

export const options = {
  vus: 1000,          // 1000 virtual users trying to book tickets
  duration: '5s',    // run for 5 seconds
};

// Read Event ID from environment variable passed to k6
const EVENT_ID = __ENV.EVENT_ID;

export default function () {
  if (!EVENT_ID) {
    fail('EVENT_ID environment variable is required!');
  }

  const url = 'http://localhost:3000/api/v1/tickets/purchase';
  const payload = JSON.stringify({
    eventId: EVENT_ID,
    userId: uuidv4(),
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
    },
  };

  const res = http.post(url, payload, params);

  check(res, {
    'status is 200 (Success)': (r) => r.status === 200,
    'status is 400 (Sold out)': (r) => r.status === 400,
    'status is 409 (OCC Conflict)': (r) => r.status === 409,
  });

  sleep(0.05); // Sleep 50ms between requests
}
