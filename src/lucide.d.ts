/**
 * Deep imports keep the bundle small: only the Sun/Moon icon nodes and
 * createElement are shipped, not the whole Lucide icon set. The package
 * ships no declarations for these paths, so they are declared here.
 */
declare module "lucide/dist/esm/createElement.mjs" {
  import type { IconNode, SVGProps } from "lucide";
  const createElement: (iconNode: IconNode, customAttrs?: SVGProps) => SVGElement;
  export default createElement;
  export { createElement };
}

declare module "lucide/dist/esm/icons/moon.mjs" {
  import type { IconNode } from "lucide";
  const Moon: IconNode;
  export default Moon;
}

declare module "lucide/dist/esm/icons/sun.mjs" {
  import type { IconNode } from "lucide";
  const Sun: IconNode;
  export default Sun;
}
