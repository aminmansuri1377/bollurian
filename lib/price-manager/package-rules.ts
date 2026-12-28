import membership from "../../data/reference/package-membership.json";
import { getRailProductIds, shouldMergeRailBolts } from "./rail-rules";
import { getStopList, isListed, resolveVariant, type StartupFamily } from "./stop-lists";
import type { Capacity, PackageId, Product, QuoteSettings } from "./types";

interface PackageParts {
  mechanic: boolean;
  rail: boolean;
  startup: StartupFamily | null;
  /** The all-steel cabin closes only the four packages that contain the startup list. */
  cabin: boolean;
}

/** Exact equipment-family membership from the invoice row audits (newest client lists take precedence). */
const PACKAGE_PARTS: Record<PackageId, PackageParts> = {
  rail: { mechanic: false, rail: true, startup: null, cabin: false },
  mechanic: { mechanic: true, rail: false, startup: null, cabin: false },
  auto: { mechanic: false, rail: false, startup: "auto", cabin: false },
  semi: { mechanic: false, rail: false, startup: "semi", cabin: false },
  "mech-auto": { mechanic: true, rail: false, startup: "auto", cabin: true },
  "mech-semi": { mechanic: true, rail: false, startup: "semi", cabin: true },
  "full-auto": { mechanic: true, rail: true, startup: "auto", cabin: true },
  "full-semi": { mechanic: true, rail: true, startup: "semi", cabin: true },

  // Phase 2: keep the new Gearless packages valid without leaking Gearbox rows into them.
  // Their dedicated products/quantities will be added incrementally in the Gearless branch.
  "gearless-mech-1to1-auto": { mechanic: false, rail: false, startup: null, cabin: false },
  "gearless-mech-2to1-auto": { mechanic: false, rail: false, startup: null, cabin: false },
  "gearless-mech-mrl-auto": { mechanic: false, rail: false, startup: null, cabin: false },
  "gearless-full-1to1-auto": { mechanic: false, rail: false, startup: null, cabin: false },
  "gearless-full-2to1-auto": { mechanic: false, rail: false, startup: null, cabin: false },
  "gearless-full-mrl-auto": { mechanic: false, rail: false, startup: null, cabin: false },
};

/** Client rule: 4-6 persons use a 6.1 kW motor, 8 persons a 7.3 kW motor (brands Behran, Elco, ABB). */
export function requiredMotorPower(capacity: Capacity): 6.1 | 7.3 {
  return capacity === "8" ? 7.3 : 6.1;
}

/** Client rule: 4-6 persons use a 7.5 kW controller, 8 persons an 11 kW one (brands Datis, Paya, Aryan). */
export function requiredControllerPower(capacity: Capacity): 7.5 | 11 {
  return capacity === "8" ? 11 : 7.5;
}

export function matchesCapacity(product: Product, capacity: Capacity): boolean {
  if (product.powerKw === undefined) return true;
  // Motors (6.1 / 7.3 kW) and controllers (7.5 / 11 kW) never share a power value, so the power alone identifies the right one.
  return product.powerKw === requiredMotorPower(capacity) || product.powerKw === requiredControllerPower(capacity);
}

/** The startup family that decides which invoice a quantity comes from; packages without startup use the automatic list. */
export function getStartupFamily(packageId: PackageId): StartupFamily {
  return PACKAGE_PARTS[packageId].startup ?? "auto";
}

export function hasRail(packageId: PackageId): boolean {
  return PACKAGE_PARTS[packageId].rail;
}

type PackageConfig = Pick<QuoteSettings, "capacity" | "railTypes" | "stops">;

/** Client list: the order of the rows inside the startup group (motor and controller share one slot). */
const STARTUP_ROW_ORDER: readonly string[] = [
  "P-MOTOR", "P-CONTROL", "P-LANDING-DOOR", "R020", "R029", "R002", "R016", "R017", "R003",
  "R037", "R036", "R034", "P-EARTH-WIRE", "R031", "R030", "R009", "R010", "R011", "R023",
  "R022", "R025", "R035", "R001", "R032", "R015", "R019", "R006", "R024", "R005", "R004",
  "R012", "R013", "R008", "R028", "R007", "P-STARTUP-BOLT10", "P-STARTUP-BOLT8",
];
const STARTUP_ROW_RANK = new Map(STARTUP_ROW_ORDER.map((slot, index) => [slot, index]));
/** Motor and controller variants share a slot; rows missing from the list (semi-only tail) keep their order at the end. */
const startupSlot = (id: string): string =>
  id.startsWith("P-MOTOR-") ? "P-MOTOR" : id.startsWith("P-CONTROL-") ? "P-CONTROL" : id;
const sortStartupRows = (ids: string[]): string[] =>
  [...ids].sort(
    (a, b) =>
      (STARTUP_ROW_RANK.get(startupSlot(a)) ?? STARTUP_ROW_ORDER.length) -
      (STARTUP_ROW_RANK.get(startupSlot(b)) ?? STARTUP_ROW_ORDER.length),
  );

/**
 * Row order follows the client's quote layout: mechanic rows, the startup rows in
 * `STARTUP_ROW_ORDER`, rail parts, then the all-steel cabin. The printed list of the chosen
 * stop count decides which standard rows exist and which variant (cabin button) is used.
 */
export function getPackageProductIds(packageId: PackageId, { capacity, railTypes, stops }: PackageConfig): string[] {
  const parts = PACKAGE_PARTS[packageId];
  const list = getStopList(stops, getStartupFamily(packageId));
  const substitutions: Record<string, string> = capacity === "8" ? membership.capacity8Substitutions : {};
  const ids: string[] = [];
  if (parts.mechanic) ids.push(...membership.mechanic.map((id) => substitutions[id] ?? id));
  if (parts.startup) {
    const motorAndController = [`P-MOTOR-${requiredMotorPower(capacity)}`, `P-CONTROL-${requiredControllerPower(capacity)}`];
    const doors = parts.startup === "auto" ? membership.autoDoors : membership.semiDoors;
    const [cabinDoor, landingDoor] = doors;
    const startup = [
      ...motorAndController,
      landingDoor,
      cabinDoor,
      ...membership.startupHead,
      ...membership.startupWiring[parts.startup],
      ...membership.startupTail,
      ...(parts.startup === "semi" ? membership.semiTail : []),
    ];
    ids.push(...sortStartupRows(startup));
  }
  const listed = list ? ids.filter((id) => isListed(list, id)).map((id) => resolveVariant(list, id)) : ids;
  if (parts.rail) {
    // Rails, brackets and clips follow the two chosen rail types. T9 + T16 turn every rail bolt into a bolt 12.
    listed.push(...getRailProductIds(railTypes));
    // Do not merge rail bolts with startup bolts: PDFs contain BOTH rows.
    listed.push(...(shouldMergeRailBolts(railTypes) ? membership.railBolts.slice(0, 1) : membership.railBolts));
  }
  if (parts.cabin) listed.push(...membership.closing);
  return listed;
}

export const WORKBOOK_ONLY_PRODUCT_IDS: readonly string[] = membership.workbookOnly;
