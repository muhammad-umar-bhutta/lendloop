// Mock notification: logs the message instead of sending a real email.
// Swap this node for an Email/Slack/Twilio node in production; the input and
// output shape stay the same.
const SUBJECTS = {
  pending: (e) => `New request to borrow your ${e.loan.toolName}`,
  approved: (e) => `Your request for the ${e.loan.toolName} was approved`,
  declined: (e) => `Your request for the ${e.loan.toolName} was declined`,
  cancelled: (e) => `A request for your ${e.loan.toolName} was cancelled`,
  returned: (e) => `Thanks for returning the ${e.loan.toolName}`,
};

const e = $input.first().json;
if (!e.recipient || !e.recipient.email) {
  throw new Error('Recipient has no email address');
}
const subject = (SUBJECTS[e.loan.status] || (() => 'LendLoop update'))(e);
const text = `Hi ${e.recipient.name}, ${subject.toLowerCase()} (${e.loan.startDate} to ${e.loan.endDate}).`;

console.log(`[mock-email] to=${lendloopMaskEmail(e.recipient.email)} subject="${subject}"`);

return [
  {
    json: {
      idempotencyKey: e.idempotencyKey,
      loanId: e.loan.id,
      kind: 'request_notification',
      outcome: 'sent',
      channel: 'mock-email',
      detail: subject,
      preview: text,
    },
  },
];
