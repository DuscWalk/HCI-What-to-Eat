export { readCatalogSnapshot } from './catalog.snapshot.js';
export { catalogController, type CatalogControllerOptions } from './catalog.controller.js';
export { getDish, getShop, listDishes, listShops, loadCatalog, reportInvalidOffer } from './catalog.service.js';
export { resolveDishOffers, estimatePrice } from './offers.js';
export { PLATFORM_CODES, PLATFORM_LABELS } from './catalog.types.js';
export type {
  Availability, CatalogDiagnostics, CatalogEntry, DishDTO, InvalidOfferDiagnostic, OfferConditions, OfferDish,
  OfferDishListing, OfferDTO, OfferShopListing, Page, PlatformCode, Portion, PriceComponents,
  PriceEstimate, PriceIssueCode, PriceResolution, ResolvedDishOffers, ShopDTO, ShopListingDTO,
} from './catalog.types.js';
