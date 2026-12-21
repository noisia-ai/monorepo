// The dashboard and mention reader each open a separate transaction.
export const studyReadLimits = "SET LOCAL statement_timeout = '15s'; SET LOCAL idle_in_transaction_session_timeout = '15s'";
