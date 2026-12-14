/* Gamification catalogue: ONE source for server (awards, caps) and client (labels, how-to-earn).
 * Principles: points only for verified, non-duplicate, party-useful actions; capped; neutral on poll choices
 * (never reward voting FOR someone); high-value actions are held 24h and are reversible. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.points = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  const ACTIONS = {
    signup:           { pts: 20, label: 'Joined with Google', cap: { life: 1 } },
    profile_complete: { pts: 80, label: 'Completed your membership', cap: { life: 1 } },
    daily_checkin:    { pts: 5, label: 'Daily check-in', cap: { day: 1 } },
    streak7:          { pts: 30, label: '7-day streak bonus', cap: { week: 1 } },
    referral_join:    { pts: 50, label: 'A friend you invited joined', cap: { day: 40 }, hold: true },
    referral_bonus:   { pts: 0, label: 'Invite milestone', cap: {} },
    share_click:      { pts: 1, label: 'Your link was opened', cap: { day: 20 } },
    poll_share:       { pts: 2, label: 'Shared a poll', cap: { day: 3 } },
    share_vote:       { pts: 3, label: 'A friend voted through your link', cap: { day: 60 }, hold: true },
    poll_vote:        { pts: 10, label: 'Took part in a poll', cap: { day: 3 } },
    opinion_approved: { pts: 5, label: 'A campaign answered your voice', cap: { day: 3 } },
    event_rsvp:       { pts: 10, label: 'RSVP to an event', cap: { day: 3 } },
    event_attend:     { pts: 40, label: 'Attended an event', cap: { day: 2 } },
    volunteer:        { pts: 25, label: 'Volunteered', cap: { life: 1 } },
    registrar_member: { pts: 10, label: 'Registered a verified member', cap: { day: 500 }, hold: true, track: 'registrar' }
  };
  const MILESTONES = [[5, 100], [10, 250], [25, 700], [50, 1500], [100, 4000]]; // [invites, bonus points]
  const RANKS = [
    { id: 'listener', name: 'Listener', sw: 'Msikilizaji', min: 0 },
    { id: 'mobiliser', name: 'Mobiliser', sw: 'Mhamasishaji', min: 100 },
    { id: 'captain', name: 'Captain', sw: 'Nahodha', min: 500 },
    { id: 'commander', name: 'Commander', sw: 'Kamanda', min: 1500 },
    { id: 'champion', name: 'Champion', sw: 'Bingwa', min: 4000 },
    { id: 'legend', name: 'Legend', sw: 'Gwiji', min: 10000 }
  ];
  function rankFor(pts) { let r = RANKS[0]; for (const x of RANKS) if (pts >= x.min) r = x; return r; }
  function nextRank(pts) { return RANKS.find(x => x.min > pts) || null; }
  const REWARDS_COPY = {
    short: 'Top members who make a real difference will be rewarded by the party.',
    long: 'The party will reward members who make a real difference: registering, mobilising and showing up. Rewards are decided and announced by the party. Points have no cash value and are not a payment for any vote. Points earned by cheating, fake or duplicate accounts are removed.'
  };
  return { ACTIONS, RANKS, MILESTONES, rankFor, nextRank, REWARDS_COPY };
});
