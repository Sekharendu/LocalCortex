declare module "virtual:search-index" {
  import type { SearchSection } from "./lib/search-index";
  const sections: SearchSection[];
  export default sections;
}
