/**
 * What the casino needs from the economy. The economy thread swaps in the real wallet later;
 * everything in the casino talks to this interface only.
 */
export interface Wallet {
  cash(id: number): number;
  /** Takes `amount` if the player has it. Returns false, and takes nothing, otherwise. */
  pay(id: number, amount: number, reason: string): boolean;
  /** Adds `amount`. */
  give(id: number, amount: number, reason: string): void;
}

export interface LedgerEntry {
  id: number;
  amount: number;
  reason: string;
}

/** A plain in-memory wallet: tests, and the server until the real economy lands. */
export class InMemoryWallet implements Wallet {
  readonly ledger: LedgerEntry[] = [];
  private readonly balances = new Map<number, number>();

  constructor(private readonly startingCash = 0) {}

  cash(id: number): number {
    return this.balances.get(id) ?? this.startingCash;
  }

  pay(id: number, amount: number, reason: string): boolean {
    if (!Number.isInteger(amount) || amount < 0 || this.cash(id) < amount) return false;
    this.balances.set(id, this.cash(id) - amount);
    if (amount > 0) this.ledger.push({ id, amount: -amount, reason });
    return true;
  }

  give(id: number, amount: number, reason: string): void {
    if (!Number.isInteger(amount) || amount <= 0) return;
    this.balances.set(id, this.cash(id) + amount);
    this.ledger.push({ id, amount, reason });
  }

  /** Forget a player who left. */
  remove(id: number): void {
    this.balances.delete(id);
  }
}
