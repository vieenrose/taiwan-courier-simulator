/**
 * Phase-3 Hero Trailer Variants & Automatic Cargo-to-Trailer Mapping.
 *
 * All 4 binary GLB trailer variants share exact 40 ft class dimensions,
 * fifth-wheel kingpin origin (0,0,0), telescoping landing gear (-1.60 m),
 * and tri-axle bogie stations (-6.10 / -7.40 / -8.70 m).
 */

export type TrailerVariant = "reefer" | "container" | "flatbed" | "tipper" | "iso_tank";

export interface TrailerVariantSpec {
  readonly id: TrailerVariant;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly glbPath: string;
  readonly liveryTitleZh: string;
  readonly liverySubZh: string;
  readonly hasSideLiveryPanel: boolean;
}

export const TRAILER_VARIANT_SPECS: Readonly<Record<TrailerVariant, TrailerVariantSpec>> = Object.freeze({
  reefer: {
    id: "reefer",
    labelZh: "冷凍冷藏廂式",
    labelEn: "Refrigerated Box",
    glbPath: "assets/models/trailer-reefer.glb",
    liveryTitleZh: "榮聯貨運",
    liverySubZh: "東海岸冷鏈物流 · COLD CHAIN",
    hasSideLiveryPanel: true,
  },
  container: {
    id: "container",
    labelZh: "40呎貨櫃板架",
    labelEn: "40 ft Container Chassis",
    glbPath: "assets/models/trailer-container.glb",
    liveryTitleZh: "東岸海運",
    liverySubZh: "PACIFIC EAST LINE",
    hasSideLiveryPanel: true,
  },
  flatbed: {
    id: "flatbed",
    labelZh: "綁帶平板貨車",
    labelEn: "Strapped-Cargo Flatbed",
    glbPath: "assets/models/trailer-flatbed.glb",
    liveryTitleZh: "華東重運",
    liverySubZh: "建材鋼構專車",
    hasSideLiveryPanel: false,
  },
  tipper: {
    id: "tipper",
    labelZh: "砂石傾卸車",
    labelEn: "Cement / Aggregate Tipper",
    glbPath: "assets/models/trailer-tipper.glb",
    liveryTitleZh: "花東建材",
    liverySubZh: "水泥砂石聯運",
    hasSideLiveryPanel: false,
  },
  iso_tank: {
    id: "iso_tank",
    labelZh: "ISO 不鏽鋼槽車",
    labelEn: "ISO Stainless Tank",
    glbPath: "assets/models/trailer-tank.glb",
    liveryTitleZh: "東岸化工",
    liverySubZh: "液態槽櫃運輸 · ISO TANK",
    hasSideLiveryPanel: false,
  },
});

export const TRAILER_VARIANT_LIST: readonly TrailerVariant[] = Object.freeze([
  "reefer",
  "container",
  "flatbed",
  "tipper",
  "iso_tank",
]);

/**
 * Deterministically map any East-Taiwan freight job cargo to its matching
 * 40 ft GLB trailer variant (reefer / container / flatbed / tipper).
 */
export function trailerVariantForCargo(cargoZh: string, cargoEn = ""): TrailerVariant {
  const text = `${cargoZh} ${cargoEn}`.toLowerCase();

  if (
    text.includes("溶劑") ||
    text.includes("槽櫃") ||
    text.includes("槽車") ||
    text.includes("化學液") ||
    text.includes("iso tank") ||
    text.includes("solvent") ||
    text.includes("chemical tank") ||
    text.includes("liquid tank")
  ) {
    return "iso_tank";
  }

  if (
    text.includes("水泥") ||
    text.includes("砂石") ||
    text.includes("河砂") ||
    text.includes("骨材") ||
    text.includes("瀝青") ||
    text.includes("碎石") ||
    text.includes("建材") ||
    text.includes("cement") ||
    text.includes("sand") ||
    text.includes("gravel") ||
    text.includes("asphalt") ||
    text.includes("aggregate")
  ) {
    return "tipper";
  }

  if (
    text.includes("大理石") ||
    text.includes("石材") ||
    text.includes("鋼材") ||
    text.includes("鋼構") ||
    text.includes("機械") ||
    text.includes("農機") ||
    text.includes("原木") ||
    text.includes("板材") ||
    text.includes("木材") ||
    text.includes("大梁") ||
    text.includes("混凝土") ||
    text.includes("玻璃") ||
    text.includes("葉片") ||
    text.includes("風機") ||
    text.includes("glass") ||
    text.includes("turbine") ||
    text.includes("blade") ||
    text.includes("oversize") ||
    text.includes("marble") ||
    text.includes("timber") ||
    text.includes("lumber") ||
    text.includes("steel") ||
    text.includes("machinery")
  ) {
    return "flatbed";
  }

  if (
    text.includes("冷凍") ||
    text.includes("冷鏈") ||
    text.includes("鮮魚") ||
    text.includes("鮮奶") ||
    text.includes("蔬果") ||
    text.includes("漁獲") ||
    text.includes("水果") ||
    text.includes("花卉") ||
    text.includes("茶葉") ||
    text.includes("fish") ||
    text.includes("milk") ||
    text.includes("dairy") ||
    text.includes("produce") ||
    text.includes("seafood") ||
    text.includes("cold") ||
    text.includes("fruit") ||
    text.includes("flower") ||
    text.includes("tea")
  ) {
    return "reefer";
  }

  // Port / intermodal / electronics / appliances / rice / coffee -> 40 ft container
  return "container";
}
