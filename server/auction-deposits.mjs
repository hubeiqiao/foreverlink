// Forever listing measurements (both houses and the current floor):
// https://wowfah.com/reports/wow-forever-auction-house-fees-measured
// Classic duration schedule and handling of refunded deposits:
// https://www.wowhead.com/classic/guide/classic-auction-house-economy
// https://warcraft.wiki.gg/wiki/Neutral_Auction_House
// Whole-stack rounding and the Forever minimum:
// https://maxdps.com/forever/auction-house#the-deposit-5-of-the-vendor-price-per-2-hours
export const saleCutPercent = {faction: 5, neutral: 15}
export const afterCut = (price, house) => price - Math.floor(price * saleCutPercent[house] / 100)
// An untagged reagent can only be estimated on the faction route. Its
// lower cut keeps the alternative value of selling owned materials high.
export const reagentAfterCut = (price, house) => afterCut(price, house === 'neutral' ? 'neutral' : 'faction')
const depositPercent = {faction: 5, neutral: 25}
const hours = [2, 8, 24]
export const depositNote = 'Forever rates (wowfah.com, maxdps.com). Classic assumptions unverified for Forever include the 2/8/24h schedule and deposits returned when the auction sells or lost on expiry. Estimates in copper.'

export function auctionDeposit(vendorSellEach, house, quantity = 1, buyPrice = null) {
  const vendorKnown = Number.isSafeInteger(vendorSellEach) && vendorSellEach >= 0
  const rate = depositPercent[house]
  const vendorTotal = vendorSellEach * quantity
  const reason = !vendorKnown ? 'Vendor sell price is unknown.'
    : !rate ? 'Auction house is unknown.'
      : !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(vendorTotal * 3)
        ? 'Auction lot size is unknown or unsupported.' : null
  if (reason) return {estimatedCopper: null, worstCaseIfExpiresCopper: null, reason}
  const estimatedCopper = hours.map(duration => Math.max(1, Math.floor(vendorTotal * rate * duration / 200)))
  return {hours, estimatedCopper,
    worstCaseIfExpiresCopper: estimatedCopper.map(deposit => buyPrice === null ? -deposit : vendorTotal - buyPrice - deposit),
    expiryBasis: buyPrice === null ? 'Deposit lost; item returned.' : 'One failed listing followed by an immediate vendor sale.'}
}
