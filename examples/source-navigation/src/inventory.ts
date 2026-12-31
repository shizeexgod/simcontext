// This comment is deliberately not an indexed declaration: function Decoy().
export interface StockEntry {
  itemId: string;
  amount: number;
}

export type StockChange = { itemId: string; delta: number };
export enum StockEvent { Added, Removed }
export const defaultCapacity = 32;

export function normalizeAmount(amount: number): number {
  return Math.max(0, Math.floor(amount));
}

export class HarborInventory {
  private slots = new Map<string, number>();
  constructor(private readonly capacity = defaultCapacity) {}

  addItem(entry: StockEntry): boolean {
    const newAmount = normalizeAmount(entry.amount);
    if (this.slots.size >= this.capacity && !this.slots.has(entry.itemId)) return false;
    this.slots.set(entry.itemId, newAmount);
    return true;
  }

  get count(): number { return this.slots.size; }
  set count(value: number) { if (value === 0) this.slots.clear(); }
  #privateUtility(): string { return "not-exported-source-body"; }
}

function ƯớcLượng(value: number): number {
  function nestedHelper(): number { return value; }
  return nestedHelper();
}

const text = "function FakeDeclaration() {}";
