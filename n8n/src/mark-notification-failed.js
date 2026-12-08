// Runs on the notification node's error output so a failed send is still
// written back to Convex (and shown on the loan) instead of vanishing.
const e = $('Verify signature').first().json;
return [
  {
    json: {
      idempotencyKey: e.idempotencyKey,
      loanId: e.loan.id,
      kind: 'request_notification',
      outcome: 'failed',
      channel: 'mock-email',
      detail: String(($input.first().json.error && $input.first().json.error.message) || 'send failed').slice(0, 200),
    },
  },
];
