// Illustrative client-side state; never run by the parser.
export class DockInventory {
  private pending = new Set<string>();

  // A separate implementation, not the server method.
  reserveItem(id: string): void {
    this.pending.add(id);
  }
}
export const inventoryStatus = "client-ready";
