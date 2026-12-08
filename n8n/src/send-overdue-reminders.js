// Mock reminder per overdue loan. Each loan is handled on its own so one bad
// address marks that reminder "failed" without stopping the others.
return $input.all().map((item) => {
  const loan = item.json;
  const base = {
    idempotencyKey: loan.idempotencyKey,
    loanId: loan.loanId,
    kind: 'overdue_reminder',
    channel: 'mock-email',
  };
  try {
    if (!loan.borrower || !loan.borrower.email) throw new Error('Borrower has no email address');
    const days = loan.daysOverdue === 1 ? '1 day' : `${loan.daysOverdue} days`;
    const subject = `Reminder: the ${loan.toolName} was due back ${days} ago`;
    console.log(`[mock-email] to=${lendloopMaskEmail(loan.borrower.email)} subject="${subject}"`);
    return { json: { ...base, outcome: 'sent', detail: subject } };
  } catch (error) {
    return { json: { ...base, outcome: 'failed', detail: String(error.message).slice(0, 200) } };
  }
});
