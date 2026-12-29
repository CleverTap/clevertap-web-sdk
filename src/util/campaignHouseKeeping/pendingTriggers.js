// Campaigns that are waiting for their delivery trigger (scroll, inactivity, exit intent, delay).
// LC can send a campaign again while it waits, e.g. on every page of an SPA. Only one copy waits at a
// time, otherwise a single trigger renders all of them and raises Notification Viewed for each.
// `state` is the per-instance state, so instances never touch each other's campaigns.

export const getCampaignId = (campaign) => campaign.wzrk_id.split('_')[0]

export const addPendingCampaign = (state, campaign) => {
  state.pendingCampaigns[getCampaignId(campaign)] = campaign
}

/**
 * If the campaign is already waiting, the new copy takes its place. The triggers that are already
 * set are kept, so that a delay does not start over.
 * @returns {boolean} false when the campaign is not waiting yet
 */
export const updatePendingCampaign = (state, campaign) => {
  if (!state.pendingCampaigns[getCampaignId(campaign)]) return false
  addPendingCampaign(state, campaign)
  return true
}

/**
 * Stops the campaign from waiting
 * @returns {Object|undefined} the latest copy, undefined when another trigger already took it
 */
export const takePendingCampaign = (state, campaignId) => {
  const campaign = state.pendingCampaigns[campaignId]
  delete state.pendingCampaigns[campaignId]
  return campaign
}
