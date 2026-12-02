/** An error the account API answers with its own status and a message for the player. */
export class AccountError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
