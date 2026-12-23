import { apiCities, recomputeCityStats } from './city-stats.js';
import { apiPreferredCity, cityPage } from './city-pages.js';
import { apiFareHistory, recomputeFareHistory } from './fare-history.js';
import { apiFleetHistory, recomputeFleetHistory } from './fleet-history.js';
import { apiPush, runPushTick, PUSH_CRON } from './push.js';
import { apiMyStreaks } from './streaks.js';
import { apiMyXp, apiXpRules, reconcileAllXp } from './progression.js';
import { apiStreakLeaderboard, apiCommunitySummary, recomputeCommunitySummary } from './community-summary.js';
import { apiDaily } from './daily.js';
import { tesla } from './tesla.js';
import { apiCreateSubmission, apiListSubmissions, apiDeleteSubmission, apiGetEvidence } from './submissions.js';
import { handleIncomingEmail, apiGetIngestionAddress, apiRotateIngestionAddress, apiCompleteForwardingSetup, apiGetSyncStatus } from './receipt-ingestion.js';
import { apiImportReceipts, apiPreviewReceipt, apiListImports } from './receipt-import.js';
import { apiListTrips, apiDeleteTrip, apiDeleteAllTrips } from './trips.js';
import { apiGetProfile, apiUpdateProfile } from './profile.js';
import { edgeCached } from './edge-cache.js';
import { apiGetVehicle, apiGetVehicleSightings, apiListVehicles, apiGetRegistryStats } from './vehicles.js';
import { apiModerationForwardingStats, apiModerationForwardingDetail, apiModerationAccess, apiListPendingVehicleSightings, apiReviewVehicleSighting, apiPromoteVehicleSighting, apiListRegistryVehicles, apiSetVehicleVisibility, apiReviewRegistryVehicle, apiListRegistryVehicleReviews, apiDeleteRegistryVehicle, apiSetRegistryVehicleVin, apiLogVehicleRide, apiModerationImportReceipts, apiModerationSearchRiders, apiGetVehicleSightingPhoto, apiDeleteVehicleSightingPhoto, apiDeletePublicSightingPhoto, apiListApprovedPhotoSightings, apiAddSightingToMap } from './moderation.js';
import { apiCreateVehicleSighting, apiCreatePhotoSighting } from './sightings.js';
import { apiSearchPlaces, apiSearchMapPlaces } from './places.js';
import { apiListServiceAreas } from './service-areas.js';
import { apiFollowingSightings, apiListPublicSightings, apiGetPublicSightingPhoto, apiListArchivedSightings, expireSightingPhotos } from './sightings-public.js';
import { apiConnectorCreateVehicleSighting } from './connector.js';
import { apiCommunityLeaderboard, apiGetRiderProfile, apiSearchRiders, leaderboardData } from './community.js';
import { apiDeleteAccount } from './account.js';
import { apiListReviews, apiListReviewComments, apiGetReviewPhoto } from './reviews.js';
import { apiFollow, apiFollowers, apiFollowing, apiFollowRequests, apiFollowStatus, apiRemoveFollower, apiResolveFollowRequest, apiUnfollow } from './follows.js';
import { apiSocialFeed, apiSocialSidebar, apiGetSocialPost, apiCreateSocialPost, apiUpdateSocialPost, apiDeleteSocialPost, apiSetSocialLike, apiListSocialComments, apiCreateSocialComment, apiUpdateSocialComment, apiDeleteSocialComment, apiCreateSocialReport, apiGetSocialPhoto, apiModerationSocialReports, apiModerationSocialOverview, apiModerationSocialResolve, apiModerationSocialAnnouncement, apiSetSocialSave, apiSetSocialPin, apiListSocialNotifications, apiReadSocialNotifications, apiSearchSocialVehicles, socialPostMeta, socialSidebarData } from './social.js';
import { apiUploadAvatar, apiDeleteAvatar, apiGetAvatar } from './avatars.js';
import { apiFleetStats, recomputeFleetStats, FLEET_STATS_CRON } from './fleet-stats.js';
import { apiFleetEta, recomputeFleetEta, apiCreateFareReport, apiListFareReports, apiReviewFareReport } from './fleet-eta.js';
import { apiHomepageStats } from './homepage-stats.js';
import { apiDmvRegistrations, apiDmvVins, runTxdmvPoll, TXDMV_CRON } from './txdmv.js';
import { runDmvStep, MODE_KEY as DMV_MODE_KEY, INVOCATION_SUBREQUESTS, SAFETY_MARGIN, apiDmvOverview, apiDmvActivity, apiDmvActivityDetail, apiDmvDirectory, apiDmvVin, apiDmvGrowth } from './txdmv-activity.js';
import { apiNews, apiNewsImage, modListNews, modUpdateNews, modUpdateNewsConfig, modRunNews, runNewsTick, NEWS_CRON } from './news.js';
import { requireModerator } from './moderation.js';
import { apiListCameraSightings, apiGetCameraSightingImage, apiCreateCameraSighting, apiCameraSightingsHistory, apiCameraSightingsHeat } from './camera-sightings.js';
import { apiMuseLogRide } from './muse-rides.js';
import { teslaRides } from './tesla-rides.js';
import { googleAuth } from './google-auth.js';
import { apiUpdateTeslaSyncOnboarding } from './onboarding.js';
import { gmail } from './gmail.js';
import { serveVideo } from './videos.js';
import { sitemap } from './sitemap.js';
import { apiReferralProgram, apiListReferrals, apiGetReferral, apiMyReferral, apiCreateReferral, apiUpdateReferral, apiDeleteReferral, apiReportReferral, apiModerationReferrals, apiModerateReferral, apiBlockReferralPoster, apiReferralSettings } from './referrals.js';
import { apiVehicleTimeline, rebuildVehicleTimelines, serveVehiclePage } from './vehicle-timeline.js';

const ALLOWED_ORIGIN = 'https://cybercabhunter.com';

function withCors(response, request) {
  const origin = request.headers.get('Origin');
  if (origin !== ALLOWED_ORIGIN) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  headers.set('Vary', 'Origin');
  return new Response(response.body, { status: response.status, headers });
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin');
      if (origin === ALLOWED_ORIGIN) {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
            'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Vary': 'Origin'
          }
        });
      }
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
      return sitemap(request, env, ctx);
    }

    if (url.pathname === '/api/cities' && request.method === 'GET') return withCors(await apiCities(request, env, ctx), request);
    if (url.pathname === '/api/me/city' && ['GET', 'PATCH'].includes(request.method)) {
      return withCors(await apiPreferredCity(request, env, await tesla.requireUserId(request, env)), request);
    }
    if (['GET', 'HEAD'].includes(request.method)) {
      const cityResponse = await cityPage(request, env, ctx);
      if (cityResponse) return cityResponse;
    }

    if (url.pathname.startsWith('/api/push/')) return withCors(await apiPush(request, env), request);

    if (url.pathname === '/health') {
      return Response.json({
        status: 'ok',
        service: 'cybercabhunter-worker',
        time: new Date().toISOString()
      });
    }

    // Which sign-in/connection providers are configured (booleans only, never
    // a credential), so pages can disable buttons that would lead nowhere.
    if (url.pathname === '/api/auth/providers' && request.method === 'GET') {
      return withCors(Response.json({
        google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        gmail: gmail.isGmailConfigured(env),
        tesla: tesla.isTeslaConfigured(env),
        tesla_rides: !!(env.TESLA_RIDES_CLIENT_ID && env.TESLA_RIDES_CLIENT_SECRET)
      }, { headers: { 'Cache-Control': 'public, max-age=300' } }), request);
    }

    // Full-page navigations (browser follows these directly) — no CORS needed.
    if (url.pathname === '/oauth/tesla/start') {
      return tesla.startOAuth(request, env);
    }
    if (url.pathname === '/oauth/tesla/callback') {
      return tesla.handleCallback(request, env);
    }

    // Google Sign-In — primary account creation, separate from the Tesla
    // Fleet API OAuth above. See worker/google-auth.js.
    if (url.pathname === '/oauth/google/start') {
      return googleAuth.startOAuth(request, env);
    }
    if (url.pathname === '/oauth/app/exchange' && request.method === 'POST') {
      return googleAuth.exchangeAppCode(request, env);
    }
    if (url.pathname === '/oauth/google/callback') {
      return googleAuth.handleCallback(request, env);
    }

    // Cross-origin fetch() calls from the frontend — need CORS headers.
    if (url.pathname === '/oauth/tesla/status' && request.method === 'GET') {
      return withCors(await tesla.handleStatus(request, env), request);
    }
    if (url.pathname === '/oauth/tesla/link' && request.method === 'POST') {
      return withCors(await tesla.apiCreateLinkToken(request, env), request);
    }
    if (url.pathname === '/oauth/tesla/disconnect' && request.method === 'POST') {
      return withCors(await tesla.handleDisconnect(request, env), request);
    }

    // Phase 1 private API — every handler resolves the authenticated user
    // itself from the bearer session; none trust an ID from the request.
    if (url.pathname === '/api/me' && request.method === 'GET') {
      return withCors(await tesla.apiMe(request, env), request);
    }
    // The one-time Tesla Sync invitation: shown / skipped / completed (worker/onboarding.js).
    if (url.pathname === '/api/onboarding/tesla-sync' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiUpdateTeslaSyncOnboarding(request, env, userId), request);
    }
    if (url.pathname === '/api/tesla/status' && request.method === 'GET') {
      return withCors(await tesla.apiTeslaStatus(request, env), request);
    }
    if (url.pathname === '/api/tesla/vehicles' && request.method === 'GET') {
      return withCors(await tesla.apiVehicles(request, env), request);
    }
    if (url.pathname === '/api/tesla/sync' && request.method === 'POST') {
      return withCors(await tesla.apiSync(request, env), request);
    }
    if (url.pathname === '/api/tesla/disconnect' && request.method === 'POST') {
      return withCors(await tesla.apiDisconnect(request, env), request);
    }
    if (url.pathname === '/api/tesla/data' && request.method === 'DELETE') {
      return withCors(await tesla.apiDeleteData(request, env), request);
    }

    // Ride-submission evidence API — every route resolves and requires the
    // authenticated user itself; none trust an ID from the request.
    if (url.pathname === '/api/submissions' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiCreateSubmission(request, env, userId), request);
    }
    if (url.pathname === '/api/submissions' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiListSubmissions(request, env, userId), request);
    }
    const evidenceMatch = url.pathname.match(/^\/api\/submissions\/([^/]+)\/evidence$/);
    if (evidenceMatch && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiGetEvidence(request, env, userId, evidenceMatch[1]), request);
    }
    const submissionIdMatch = url.pathname.match(/^\/api\/submissions\/([^/]+)$/);
    if (submissionIdMatch && request.method === 'DELETE') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiDeleteSubmission(request, env, userId, submissionIdMatch[1]), request);
    }

    // The supported service areas (worker/service-areas.js) — public; the
    // pages build their City dropdown and city filters from it.
    if (url.pathname === '/api/service-areas' && request.method === 'GET') {
      return withCors(apiListServiceAreas(), request);
    }

    // Place search for the Zones map's search box (worker/places.js). Public, Austin only.
    if (url.pathname === '/api/places/map' && request.method === 'GET') {
      return withCors(await apiSearchMapPlaces(request, env, ctx), request);
    }

    // Location search for the sighting form (worker/places.js). Signed in only.
    if (url.pathname === '/api/places' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiSearchPlaces(request, env), request);
    }

    // Photo sighting (worker/sightings.js): multipart — a required photo
    // (stored in R2) plus the same sighting fields. What the sighting drawer
    // submits; creates the same pending, private sighting records.
    if (url.pathname === '/api/vehicle-sightings/photo' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiCreatePhotoSighting(request, env, userId), request);
    }

    // Structured JSON sighting submission (worker/sightings.js) — separate
    // from the file-upload-only /api/submissions above. Wired to the real
    // sighting drawer since Phase 3D-B.
    if (url.pathname === '/api/vehicle-sightings' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiCreateVehicleSighting(request, env, userId), request);
    }

    // Muse connector: shared-secret, submit-only, server-to-server (no CORS).
    // See worker/connector.js.
    if (url.pathname === '/api/connector/vehicle-sightings' && request.method === 'POST') {
      return apiConnectorCreateVehicleSighting(request, env);
    }

    // Muse machine endpoint: records one ride on an existing, publicly eligible
    // vehicle. Separate bearer secret (MUSE_RIDES_TOKEN), server-to-server (no
    // CORS). See worker/muse-rides.js.
    if (url.pathname === '/api/integrations/muse/robotaxi-rides' && request.method === 'POST') {
      return apiMuseLogRide(request, env);
    }

    // Moderator-only review queue (worker/moderation.js) — auth AND role
    // are both checked inside these handlers via requireModerator, not
    // here, since a 401-vs-403 split doesn't fit the plain "if (!userId)"
    // shape every other inline check above uses.
    if (url.pathname === '/api/moderation/forwarding-detail' && request.method === 'GET') {
      return withCors(await apiModerationForwardingDetail(request, env), request);
    }
    if (url.pathname === '/api/moderation/forwarding-stats' && request.method === 'GET') {
      return withCors(await apiModerationForwardingStats(request, env), request);
    }
    if (url.pathname === '/api/moderation/access' && request.method === 'GET') {
      return withCors(await apiModerationAccess(request, env), request);
    }
    // Optional direct Gmail receipt import (worker/gmail.js) — a second,
    // separate Google authorization run by an already signed-in rider.
    // Connect/status/disconnect resolve the rider from the bearer session;
    // the callback is Google's redirect (a full navigation, no CORS) and
    // identifies the rider only by the single-use state from /connect.
    if (url.pathname === '/api/gmail/connect' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await gmail.apiConnect(request, env, userId), request);
    }
    if (url.pathname === '/api/gmail/callback' && request.method === 'GET') {
      return gmail.handleCallback(request, env, ctx);
    }
    if (url.pathname === '/api/gmail/status' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await gmail.apiStatus(request, env, userId), request);
    }
    if (url.pathname === '/api/gmail/disconnect' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await gmail.apiDisconnect(request, env, userId), request);
    }

    // Moderator receipt import: the same pipeline as /api/rides/import, as a chosen rider.
    if (url.pathname === '/api/moderation/receipt-import' && request.method === 'POST') {
      return withCors(await apiModerationImportReceipts(request, env), request);
    }
    if (url.pathname === '/api/moderation/riders' && request.method === 'GET') {
      return withCors(await apiModerationSearchRiders(request, env), request);
    }
    if (url.pathname === '/api/moderation/vehicle-sightings' && request.method === 'GET') {
      return withCors(await apiListPendingVehicleSightings(request, env), request);
    }
    if (url.pathname === '/api/moderation/robotaxi-vehicles' && request.method === 'GET') {
      return withCors(await apiListRegistryVehicles(request, env), request);
    }
    const moderationVehicleReviewMatch = url.pathname.match(/^\/api\/moderation\/robotaxi-vehicles\/([^/]+)\/review$/);
    if (moderationVehicleReviewMatch && request.method === 'POST') {
      return withCors(await apiReviewRegistryVehicle(request, env, moderationVehicleReviewMatch[1]), request);
    }
    const moderationVehicleReviewsMatch = url.pathname.match(/^\/api\/moderation\/robotaxi-vehicles\/([^/]+)\/reviews$/);
    if (moderationVehicleReviewsMatch && request.method === 'GET') {
      return withCors(await apiListRegistryVehicleReviews(request, env, moderationVehicleReviewsMatch[1]), request);
    }
    const moderationVehicleRidesMatch = url.pathname.match(/^\/api\/moderation\/robotaxi-vehicles\/([^/]+)\/rides$/);
    if (moderationVehicleRidesMatch && request.method === 'POST') {
      return withCors(await apiLogVehicleRide(request, env, moderationVehicleRidesMatch[1]), request);
    }
    const moderationVehicleVinMatch = url.pathname.match(/^\/api\/moderation\/robotaxi-vehicles\/([^/]+)\/vin$/);
    if (moderationVehicleVinMatch && request.method === 'POST') {
      return withCors(await apiSetRegistryVehicleVin(request, env, moderationVehicleVinMatch[1]), request);
    }
    const moderationVehicleMatch = url.pathname.match(/^\/api\/moderation\/robotaxi-vehicles\/([^/]+)$/);
    if (moderationVehicleMatch && request.method === 'PATCH') {
      return withCors(await apiSetVehicleVisibility(request, env, moderationVehicleMatch[1]), request);
    }
    if (moderationVehicleMatch && request.method === 'DELETE') {
      return withCors(await apiDeleteRegistryVehicle(request, env, moderationVehicleMatch[1]), request);
    }
    if (url.pathname === '/api/moderation/approved-photo-sightings' && request.method === 'GET') {
      return withCors(await apiListApprovedPhotoSightings(request, env), request);
    }
    const moderationMapMatch = url.pathname.match(/^\/api\/moderation\/vehicle-sightings\/([^/]+)\/map$/);
    if (moderationMapMatch && request.method === 'POST') {
      return withCors(await apiAddSightingToMap(request, env, moderationMapMatch[1]), request);
    }
    const moderationPromoteMatch = url.pathname.match(/^\/api\/moderation\/vehicle-sightings\/([^/]+)\/promote$/);
    if (moderationPromoteMatch && request.method === 'POST') {
      return withCors(await apiPromoteVehicleSighting(request, env, moderationPromoteMatch[1]), request);
    }
    const moderationSightingPhotoMatch = url.pathname.match(/^\/api\/moderation\/vehicle-sightings\/([^/]+)\/photo$/);
    if (moderationSightingPhotoMatch && request.method === 'GET') {
      return withCors(await apiGetVehicleSightingPhoto(request, env, moderationSightingPhotoMatch[1]), request);
    }
    if (moderationSightingPhotoMatch && request.method === 'DELETE') {
      return withCors(await apiDeleteVehicleSightingPhoto(request, env, moderationSightingPhotoMatch[1]), request);
    }
    const moderationPublicPhotoMatch = url.pathname.match(/^\/api\/moderation\/sightings\/([^/]+)\/photo$/);
    if (moderationPublicPhotoMatch && request.method === 'DELETE') {
      return withCors(await apiDeletePublicSightingPhoto(request, env, moderationPublicPhotoMatch[1]), request);
    }
    // Spotter XP: the full reconcile now (moderators; normally the daily cron).
    if (url.pathname === '/api/moderation/xp/reconcile' && request.method === 'POST') {
      const auth = await requireModerator(request, env);
      if (auth.error) return withCors(Response.json({ success: false, error: auth.error === 'unauthenticated' ? 'unauthenticated' : 'forbidden' }, { status: auth.error === 'unauthenticated' ? 401 : 403 }), request);
      return withCors(Response.json({ success: true, ...(await reconcileAllXp(env)) }), request);
    }
    const moderationReviewMatch = url.pathname.match(/^\/api\/moderation\/vehicle-sightings\/([^/]+)$/);
    if (moderationReviewMatch && request.method === 'PATCH') {
      return withCors(await apiReviewVehicleSighting(request, env, moderationReviewMatch[1]), request);
    }

    if (url.pathname === '/api/receipt-ingestion/address' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiGetIngestionAddress(request, env, userId), request);
    }
    if (url.pathname === '/api/receipt-ingestion/setup/complete' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiCompleteForwardingSetup(request, env, userId), request);
    }
    if (url.pathname === '/api/receipt-ingestion/address/rotate' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiRotateIngestionAddress(request, env, userId), request);
    }

    if (url.pathname === '/api/trips' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiListTrips(request, env, userId), request);
    }
    if (url.pathname === '/api/trips' && request.method === 'DELETE') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiDeleteAllTrips(request, env, userId), request);
    }
    const tripIdMatch = url.pathname.match(/^\/api\/trips\/([^/]+)$/);
    if (tripIdMatch && request.method === 'DELETE') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiDeleteTrip(request, env, userId, tripIdMatch[1]), request);
    }

    // Receipt sync: historical import and the rider's sync/forwarding status.
    if (url.pathname === '/api/rides/imports' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiListImports(request, env, userId), request);
    }
    if (url.pathname === '/api/rides/import/preview' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiPreviewReceipt(request, env, userId), request);
    }
    if (url.pathname === '/api/rides/import' && request.method === 'POST') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiImportReceipts(request, env, userId), request);
    }
    if (url.pathname === '/api/rides/sync-status' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiGetSyncStatus(request, env, userId), request);
    }

    // The signed-in rider deletes their own account (worker/account.js). The
    // account is always the session's; nothing in the request names it.
    if (url.pathname === '/api/account' && request.method === 'DELETE') {
      return withCors(await apiDeleteAccount(request, env), request);
    }

    // Profile pictures (worker/avatars.js): the signed-in rider's own only;
    // the generated variants are public by their random key.
    if (url.pathname === '/api/profile/avatar' && request.method === 'POST') {
      return withCors(await apiUploadAvatar(request, env), request);
    }
    if (url.pathname === '/api/profile/avatar' && request.method === 'DELETE') {
      return withCors(await apiDeleteAvatar(request, env), request);
    }
    const avatarMatch = url.pathname.match(/^\/api\/avatars\/([^/]+)\/([^/]+)$/);
    if (avatarMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      return withCors(await apiGetAvatar(request, env, avatarMatch[1], avatarMatch[2]), request);
    }

    if (url.pathname === '/api/profile' && request.method === 'GET') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiGetProfile(request, env, userId), request);
    }
    if (url.pathname === '/api/profile' && request.method === 'PATCH') {
      const userId = await tesla.requireUserId(request, env);
      if (!userId) return withCors(Response.json({ authenticated: false }, { status: 401 }), request);
      return withCors(await apiUpdateProfile(request, env, userId), request);
    }

    // Public Cybercab Sightings gallery (worker/sightings-public.js): approved
    // photo sightings only, and their photos by random public id. Public GETs.
    if (url.pathname === '/api/sightings' && request.method === 'GET') {
      return withCors(await apiListPublicSightings(request, env, ctx), request);
    }
    // Archived gallery sightings recovered after the Dec 2026 data loss.
    if (url.pathname === '/api/sightings/archived' && request.method === 'GET') {
      return withCors(await apiListArchivedSightings(request, env), request);
    }
    // The maps' Following filter: signed in, per viewer, never cached.
    if (url.pathname === '/api/sightings/following' && request.method === 'GET') {
      return withCors(await apiFollowingSightings(request, env), request);
    }
    const sightingPhotoMatch = url.pathname.match(/^\/api\/sightings\/([^/]+)\/photo$/);
    if (sightingPhotoMatch && request.method === 'GET') {
      return withCors(await apiGetPublicSightingPhoto(request, env, sightingPhotoMatch[1]), request);
    }

    // Live Fleet & Fares stats (worker/fleet-stats.js): public, edge-cached.
    // Fleet ETA estimates (worker/fleet-eta.js): one precomputed row per city,
    // edge-cached for an hour; rider fare/wait reports and their moderation.
    if (['/api/fare-history', '/api/fare-history/summary'].includes(url.pathname) && request.method === 'GET') {
      return withCors(await apiFareHistory(request, env, ctx), request);
    }
    if (url.pathname === '/api/fleet-history' && request.method === 'GET') {
      return withCors(await apiFleetHistory(request, env, ctx), request);
    }
    if (url.pathname === '/api/fleet-eta' && request.method === 'GET') {
      return withCors(await apiFleetEta(request, env, ctx), request);
    }
    if (url.pathname === '/api/fare-reports' && request.method === 'POST') {
      return withCors(await apiCreateFareReport(request, env), request);
    }
    if (url.pathname === '/api/moderation/fare-reports' && request.method === 'GET') {
      return withCors(await apiListFareReports(request, env), request);
    }
    const fareReportReview = url.pathname.match(/^\/api\/moderation\/fare-reports\/([0-9a-f-]{36})$/i);
    if (fareReportReview && request.method === 'POST') {
      return withCors(await apiReviewFareReport(request, env, fareReportReview[1]), request);
    }
    if (url.pathname === '/api/fleet-stats' && request.method === 'GET') {
      return withCors(await apiFleetStats(request, env, ctx), request);
    }
    // Texas DMV automated-vehicle registrations (worker/txdmv.js): read from the
    // daily D1 snapshots only, never TxDMV itself. Public, edge-cached.
    // News (worker/news.js): the public feed, and the moderator's tools
    // (each checks requireModerator before anything else).
    if (url.pathname === '/api/news' && request.method === 'GET') {
      return withCors(await apiNews(request, env, ctx), request);
    }
    const newsImg = url.pathname.match(/^\/news-img\/([0-9a-f-]{36})\.webp$/i);
    if (newsImg && (request.method === 'GET' || request.method === 'HEAD')) {
      return apiNewsImage(request, env, newsImg[1]);
    }
    if (url.pathname.startsWith('/api/moderation/news')) {
      const auth = await requireModerator(request, env);
      if (auth.error) {
        return withCors(auth.error === 'unauthenticated'
          ? Response.json({ authenticated: false }, { status: 401 })
          : Response.json({ success: false, error: 'forbidden' }, { status: 403 }), request);
      }
      if (url.pathname === '/api/moderation/news' && request.method === 'GET') return withCors(await modListNews(request, env), request);
      if (url.pathname === '/api/moderation/news-config' && request.method === 'PUT') return withCors(await modUpdateNewsConfig(request, env), request);
      if (url.pathname === '/api/moderation/news/run' && request.method === 'POST') return withCors(await modRunNews(request, env), request);
      const one = url.pathname.match(/^\/api\/moderation\/news\/([0-9a-f-]{36})$/i);
      if (one && request.method === 'POST') return withCors(await modUpdateNews(request, env, one[1]), request);
      return withCors(Response.json({ success: false, error: 'not_found' }, { status: 404 }), request);
    }
    if (url.pathname === '/api/dmv-registrations' && request.method === 'GET') {
      return withCors(await apiDmvRegistrations(request, env, ctx), request);
    }
    if (url.pathname === '/api/dmv-registrations/vins' && request.method === 'GET') {
      return withCors(await apiDmvVins(request, env), request);
    }
    // The DMV tracker (worker/txdmv-activity.js): registration activity between
    // our daily snapshots, decoded VINs. Public, read-only, edge-cached.
    if (url.pathname.startsWith('/api/dmv/') && request.method === 'GET') {
      if (url.pathname === '/api/dmv/overview') return withCors(await apiDmvOverview(request, env, ctx), request);
      if (url.pathname === '/api/dmv/activity') return withCors(await apiDmvActivity(request, env, ctx), request);
      if (url.pathname === '/api/dmv/growth') return withCors(await apiDmvGrowth(request, env, ctx), request);
      if (url.pathname === '/api/dmv/vins') return withCors(await apiDmvDirectory(request, env, ctx), request);
      const update = url.pathname.match(/^\/api\/dmv\/activity\/(\d{4}-\d\d-\d\d)$/);
      if (update) return withCors(await apiDmvActivityDetail(request, env, ctx, update[1]), request);
      const one = url.pathname.match(/^\/api\/dmv\/vins\/([A-Za-z0-9]{17})$/);
      if (one) return withCors(await apiDmvVin(request, env, ctx, one[1]), request);
      return withCors(Response.json({ success: false, error: 'not_found' }, { status: 404 }), request);
    }
    // The homepage's city rows and hero numbers (worker/homepage-stats.js): public, edge-cached.
    if (url.pathname === '/api/daily' && request.method === 'GET') {
      return withCors(await apiDaily(request, env, ctx), request);
    }
    if (url.pathname === '/api/activity' || /^\/calendar(?:\.html)?\/?$/.test(url.pathname)) {
      return withCors(Response.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request);
    }
    if (url.pathname === '/api/homepage-stats' && request.method === 'GET') {
      return withCors(await apiHomepageStats(request, env, ctx), request);
    }

    // Community page (worker/community.js): the leaderboard and public rider
    // profiles. Public GETs; only opted-in riders are ever identified.
    if (url.pathname === '/api/community/leaderboard' && request.method === 'GET') {
      return withCors(await apiCommunityLeaderboard(request, env, ctx), request);
    }
    // Spotting Streaks (worker/streaks.js): the signed-in rider's own streaks
    // (live, never cached) and the public streak rankings (opted-in riders only).
    if (url.pathname === '/api/streaks/me' && request.method === 'GET') {
      return withCors(await apiMyStreaks(request, env), request);
    }
    if (url.pathname === '/api/streaks/leaderboard' && request.method === 'GET') {
      return withCors(await apiStreakLeaderboard(request, env, ctx), request);
    }
    if (url.pathname === '/api/community/summary' && request.method === 'GET') {
      return withCors(await apiCommunitySummary(request, env, ctx), request);
    }
    // Spotter XP, levels, ranks and missions (worker/progression.js).
    if (url.pathname === '/api/xp/me' && request.method === 'GET') {
      return withCors(await apiMyXp(request, env), request);
    }
    if (url.pathname === '/api/xp/rules' && request.method === 'GET') {
      return withCors(await apiXpRules(), request);
    }
    if (url.pathname === '/api/rider-search' && request.method === 'GET') {
      return withCors(await apiSearchRiders(request, env), request);
    }
    const riderApiMatch = url.pathname.match(/^\/api\/riders\/([^/]+)$/);
    if (riderApiMatch && request.method === 'GET') {
      return withCors(await apiGetRiderProfile(request, env, ctx, riderApiMatch[1]), request);
    }

    // The old Reviews section (worker/reviews.js) became the Social section
    // (worker/social.js; every review was copied into a post by migration
    // 0044). Its reads stay for old links; its writes are retired, so nothing
    // can add a review the Social feed would not show.
    if (url.pathname === '/api/reviews' && request.method === 'GET') {
      return withCors(await apiListReviews(request, env), request);
    }
    const reviewCommentsMatch = url.pathname.match(/^\/api\/reviews\/([^/]+)\/comments$/);
    if (reviewCommentsMatch && request.method === 'GET') {
      return withCors(await apiListReviewComments(request, env, reviewCommentsMatch[1]), request);
    }
    if (/^\/api\/(reviews(\/[^/]+(\/(like|comments))?)?|review-comments\/[^/]+)$/.test(url.pathname) && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      return withCors(Response.json({ success: false, error: 'moved_to_social', message: 'Reviews are now part of Community Social: attach a ride review to a post.' }, { status: 410 }), request);
    }

    // Followers & Following (worker/follows.js).
    if (url.pathname === '/api/follow-requests' && request.method === 'GET') {
      return withCors(await apiFollowRequests(request, env), request);
    }
    const followRequest = url.pathname.match(/^\/api\/follow-requests\/([^/]+)\/(accept|decline)$/);
    if (followRequest && request.method === 'POST') {
      return withCors(await apiResolveFollowRequest(request, env, followRequest[1], followRequest[2] === 'accept'), request);
    }
    const removeFollower = url.pathname.match(/^\/api\/followers\/([^/]+)$/);
    if (removeFollower && request.method === 'DELETE') {
      return withCors(await apiRemoveFollower(request, env, removeFollower[1]), request);
    }
    const followList = url.pathname.match(/^\/api\/follows\/([^/]+)\/(followers|following)$/);
    if (followList && request.method === 'GET') {
      return withCors(await (followList[2] === 'followers' ? apiFollowers : apiFollowing)(request, env, followList[1]), request);
    }
    const followOne = url.pathname.match(/^\/api\/follows\/([^/]+)$/);
    if (followOne && request.method === 'GET') return withCors(await apiFollowStatus(request, env, followOne[1]), request);
    if (followOne && request.method === 'PUT') return withCors(await apiFollow(request, env, followOne[1]), request);
    if (followOne && request.method === 'DELETE') return withCors(await apiUnfollow(request, env, followOne[1]), request);

    // Robotaxi referral directory (worker/referrals.js).
    if (url.pathname.startsWith('/api/referrals') || url.pathname.startsWith('/api/moderation/referrals')) {
      const m = request.method, path = url.pathname;
      if (path === '/api/referrals/program' && m === 'GET') return withCors(await apiReferralProgram(request, env, ctx), request);
      if (path === '/api/referrals' && m === 'GET') return withCors(await apiListReferrals(request, env, ctx), request);
      if (path === '/api/referrals' && m === 'POST') return withCors(await apiCreateReferral(request, env), request);
      if (path === '/api/referrals/mine' && m === 'GET') return withCors(await apiMyReferral(request, env), request);
      if (path === '/api/referrals/mine' && m === 'PATCH') return withCors(await apiUpdateReferral(request, env), request);
      if (path === '/api/referrals/mine' && m === 'DELETE') return withCors(await apiDeleteReferral(request, env), request);
      const report = path.match(/^\/api\/referrals\/([^/]+)\/report$/);
      if (report && m === 'POST') return withCors(await apiReportReferral(request, env, report[1]), request);
      const one = path.match(/^\/api\/referrals\/([^/]+)$/);
      if (one && m === 'GET') return withCors(await apiGetReferral(request, env, ctx, one[1]), request);
      if (path === '/api/moderation/referrals' && m === 'GET') return withCors(await apiModerationReferrals(request, env), request);
      if (path === '/api/moderation/referrals/action' && m === 'POST') return withCors(await apiModerateReferral(request, env), request);
      if (path === '/api/moderation/referrals/block' && m === 'POST') return withCors(await apiBlockReferralPoster(request, env), request);
      if (path === '/api/moderation/referrals/settings' && (m === 'GET' || m === 'PUT')) return withCors(await apiReferralSettings(request, env), request);
    }

    // Community Social (worker/social.js).
    if (url.pathname === '/api/social/feed' && request.method === 'GET') {
      return withCors(await apiSocialFeed(request, env, ctx), request);
    }
    if (url.pathname === '/api/social/sidebar' && request.method === 'GET') {
      return withCors(await apiSocialSidebar(request, env, ctx), request);
    }
    if (url.pathname === '/api/social/posts' && request.method === 'POST') {
      return withCors(await apiCreateSocialPost(request, env), request);
    }
    if (url.pathname === '/api/social/reports' && request.method === 'POST') {
      return withCors(await apiCreateSocialReport(request, env), request);
    }
    const socialLike = url.pathname.match(/^\/api\/social\/posts\/([^/]+)\/like$/);
    if (socialLike && (request.method === 'PUT' || request.method === 'DELETE')) {
      return withCors(await apiSetSocialLike(request, env, socialLike[1], request.method === 'PUT'), request);
    }
    const socialSave = url.pathname.match(/^\/api\/social\/posts\/([^/]+)\/save$/);
    if (socialSave && (request.method === 'PUT' || request.method === 'DELETE')) {
      return withCors(await apiSetSocialSave(request, env, socialSave[1], request.method === 'PUT'), request);
    }
    const socialPin = url.pathname.match(/^\/api\/social\/posts\/([^/]+)\/pin$/);
    if (socialPin && (request.method === 'PUT' || request.method === 'DELETE')) {
      return withCors(await apiSetSocialPin(request, env, socialPin[1], request.method === 'PUT'), request);
    }
    if (url.pathname === '/api/social/notifications' && request.method === 'GET') {
      return withCors(await apiListSocialNotifications(request, env), request);
    }
    if (url.pathname === '/api/social/notifications/read' && request.method === 'POST') {
      return withCors(await apiReadSocialNotifications(request, env), request);
    }
    if (url.pathname === '/api/social/vehicles' && request.method === 'GET') {
      return withCors(await apiSearchSocialVehicles(request, env), request);
    }
    const socialComments = url.pathname.match(/^\/api\/social\/posts\/([^/]+)\/comments$/);
    if (socialComments && request.method === 'GET') {
      return withCors(await apiListSocialComments(request, env, socialComments[1]), request);
    }
    if (socialComments && request.method === 'POST') {
      return withCors(await apiCreateSocialComment(request, env, socialComments[1]), request);
    }
    const socialPost = url.pathname.match(/^\/api\/social\/posts\/([^/]+)$/);
    if (socialPost && request.method === 'GET') return withCors(await apiGetSocialPost(request, env, socialPost[1]), request);
    if (socialPost && request.method === 'PATCH') return withCors(await apiUpdateSocialPost(request, env, socialPost[1]), request);
    if (socialPost && request.method === 'DELETE') return withCors(await apiDeleteSocialPost(request, env, socialPost[1]), request);
    const socialComment = url.pathname.match(/^\/api\/social\/comments\/([^/]+)$/);
    if (socialComment && request.method === 'PATCH') return withCors(await apiUpdateSocialComment(request, env, socialComment[1]), request);
    if (socialComment && request.method === 'DELETE') return withCors(await apiDeleteSocialComment(request, env, socialComment[1]), request);
    const socialPhoto = url.pathname.match(/^\/api\/social\/photos\/([^/]+)$/);
    if (socialPhoto && (request.method === 'GET' || request.method === 'HEAD')) {
      return withCors(await apiGetSocialPhoto(request, env, socialPhoto[1]), request);
    }
    if (url.pathname === '/api/moderation/social/overview' && request.method === 'GET') {
      return withCors(await apiModerationSocialOverview(request, env), request);
    }
    if (url.pathname === '/api/moderation/social/reports' && request.method === 'GET') {
      return withCors(await apiModerationSocialReports(request, env), request);
    }
    if (url.pathname === '/api/moderation/social/resolve' && request.method === 'POST') {
      return withCors(await apiModerationSocialResolve(request, env), request);
    }
    if (url.pathname === '/api/moderation/social/announcement' && (request.method === 'PUT' || request.method === 'DELETE')) {
      return withCors(await apiModerationSocialAnnouncement(request, env, ctx), request);
    }
    const reviewPhotoMatch = url.pathname.match(/^\/api\/review-photos\/([^/]+)$/);
    if (reviewPhotoMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      return withCors(await apiGetReviewPhoto(request, env, reviewPhotoMatch[1]), request);
    }

    // Camera-watch Cybercab detections for the Zones map (worker/camera-sightings.js):
    // public GETs; the POST is the hourly watch's bearer-token upload
    // (server-to-server, no CORS).
    if (url.pathname === '/api/camera-sightings' && request.method === 'GET') {
      return withCors(await apiListCameraSightings(request, env, ctx), request);
    }
    // Every detection in a window, for the /replay page (public, paged).
    if (url.pathname === '/api/camera-sightings/history' && request.method === 'GET') {
      return withCors(await apiCameraSightingsHistory(request, env, ctx), request);
    }
    if (url.pathname === '/api/camera-sightings/heat' && request.method === 'GET') {
      return withCors(await apiCameraSightingsHeat(request, env, ctx), request);
    }
    if (url.pathname === '/api/camera-sightings' && request.method === 'POST') {
      return apiCreateCameraSighting(request, env);
    }
    const cameraImageMatch = url.pathname.match(/^\/api\/camera-sightings\/([^/]+)\/image$/);
    if (cameraImageMatch && request.method === 'GET') {
      return withCors(await apiGetCameraSightingImage(request, env, cameraImageMatch[1]), request);
    }

    // Public robotaxi vehicle info (worker/vehicles.js) — deliberately the
    // only /api/* route with no tesla.requireUserId check. Backs the future
    // Phase 3C public vehicle page; nothing here is rider-specific.
    // Two aggregate numbers for the homepage (public, GET only, same gate).
    if (url.pathname === '/api/registry/stats' && request.method === 'GET') {
      return withCors(await apiGetRegistryStats(request, env), request);
    }
    // The registry list behind the /vehicles page: public, GET only, and gated
    // by the same rule as the per-vehicle route below.
    // These three are the same for everyone and already promise 60 s
    // (Cache-Control): served from the edge cache for that long (worker/edge-cache.js).
    if (url.pathname === '/api/robotaxi-vehicles' && request.method === 'GET') {
      return withCors(await edgeCached(request, ctx, () => apiListVehicles(request, env)), request);
    }
    // A public vehicle's timeline (worker/vehicle-timeline.js): precomputed daily, cached 1 hour.
    const vehicleTimelineMatch = url.pathname.match(/^\/api\/robotaxi-vehicles\/([^/]+)\/timeline$/);
    if (vehicleTimelineMatch && request.method === 'GET') {
      return withCors(await apiVehicleTimeline(request, env, ctx, vehicleTimelineMatch[1]), request);
    }
    const vehicleSightingsMatch = url.pathname.match(/^\/api\/robotaxi-vehicles\/([^/]+)\/sightings$/);
    if (vehicleSightingsMatch && request.method === 'GET') {
      return withCors(await edgeCached(request, ctx, () => apiGetVehicleSightings(request, env, vehicleSightingsMatch[1])), request);
    }
    const vehicleIdMatch = url.pathname.match(/^\/api\/robotaxi-vehicles\/([^/]+)$/);
    if (vehicleIdMatch && request.method === 'GET') {
      return withCors(await edgeCached(request, ctx, () => apiGetVehicle(request, env, vehicleIdMatch[1])), request);
    }

    // Tesla Ride Sync — a separate Fleet API OAuth subsystem from the routes
    // above. See worker/tesla-rides.js. No ride-history endpoint exists: Tesla
    // documents none (docs/tesla-ride-sync.md).
    if (url.pathname === '/api/tesla/rides/connect' && request.method === 'GET') {
      return withCors(await teslaRides.startAuthorization(request, env), request);
    }
    // Reached by Tesla's own redirect, not a fetch() — no CORS handling,
    // matching /oauth/tesla/callback.
    if (url.pathname === '/api/tesla/rides/callback' && request.method === 'GET') {
      return await teslaRides.handleCallback(request, env);
    }
    if (url.pathname === '/api/tesla/rides/status' && request.method === 'GET') {
      return withCors(await teslaRides.apiStatus(request, env), request);
    }
    if (url.pathname === '/api/tesla/rides/disconnect' && request.method === 'POST') {
      return withCors(await teslaRides.apiDisconnect(request, env), request);
    }

    // Removed Nov 2026 (docs/tesla-ride-sync.md): the server-side ownerapi
    // sign-in (/oauth/robotaxi/*, /api/robotaxi/*) and the temporary Fleet API
    // capability audit (/api/tesla/debug/capabilities). Tesla documents no
    // third-party ride-history API, and the audit was done.

    // Public vehicle page shell (Phase 3C): vehicle.html is ONE static file
    // that serves every /vehicle/:id — the page itself reads the id from
    // location.pathname and calls the public GET /api/robotaxi-vehicles/:id
    // above. No literal file exists at /vehicle/<every possible id>, and this
    // is otherwise a one-file-per-page static site with no router, so this is
    // the smallest way to make that URL work when loaded directly: serve
    // vehicle.html's bytes for the request without a redirect, so the
    // browser's address bar (and this page's own location.pathname) keep the
    // real /vehicle/:id URL.
    // The asset is requested as '/vehicle', NOT '/vehicle.html': Cloudflare's
    // default static-assets handling (html_handling "auto-trailing-slash")
    // answers '/vehicle.html' with a 307 redirect to '/vehicle', and that
    // redirect was being handed straight back to the browser, so every
    // /vehicle/:id sent the visitor to /vehicle. '/vehicle' is the canonical
    // URL of vehicle.html and is served directly with a 200.
    // /rider/:handle serves rider.html the same way (requested as '/rider').
    // The Community page runs through the Worker first (wrangler.jsonc
    // run_worker_first) only so a shared post link gets its own preview tags.
    if (url.pathname === '/community' && (request.method === 'GET' || request.method === 'HEAD')) {
      return socialPostMeta(request, env);
    }
    const riderPageMatch = url.pathname.match(/^\/rider\/([^/]+)$/);
    if (riderPageMatch && request.method === 'GET') {
      const assetUrl = new URL(request.url);
      assetUrl.pathname = '/rider';
      return env.ASSETS.fetch(new Request(assetUrl, request));
    }
    // A public vehicle's page: its own share/SEO tags and Car data, server-rendered;
    // a pending, private, removed or unknown id is a 404 (worker/vehicle-timeline.js).
    const vehicleAlias = url.pathname.match(/^\/vehicles\/([a-f0-9-]{36})\/?$|^\/vehicle\/([a-f0-9-]{36})\/$/i);
    if (vehicleAlias && ['GET', 'HEAD'].includes(request.method)) {
      return Response.redirect(new URL('/vehicle/' + (vehicleAlias[1] || vehicleAlias[2]), url), 308);
    }
    const vehiclePageMatch = url.pathname.match(/^\/vehicle\/([^/]+)$/);
    if (vehiclePageMatch && request.method === 'GET') {
      return serveVehiclePage(request, env, ctx, vehiclePageMatch[1]);
    }

    // Fleet ROI and Fleet ETA are two views of one Simulation page. The old
    // URLs (with or without .html) are permanent redirects there, so old
    // links, bookmarks and link previews keep working: /fleet-calculator opens
    // Fleet ROI, /dispatch-comparison opens Fleet ETA (?view=eta).
    const oldSimulationPage = url.pathname.match(/^\/(dispatch-comparison|fleet-calculator)(?:\.html)?$/);
    if (oldSimulationPage && (request.method === 'GET' || request.method === 'HEAD')) {
      const target = new URL('/simulation', url);
      if (oldSimulationPage[1] === 'dispatch-comparison') target.searchParams.set('view', 'eta');
      return Response.redirect(target, 301);
    }

    // The site's images moved from the web root into /images/. The old root
    // URLs (/Cybercab2.png ...) are permanent redirects to the new place, so
    // an external link, a cached page or a link preview that still points at
    // them keeps working. Only these known files (Cybercab.png was removed
    // with the Fleet ETA page; RedModelY.png lives only at /images/): any other path
    // falls through to the static site unchanged.
    const legacyImage = url.pathname.match(/^\/(Cybercab2|CybercabFlipped|HeroImage)\.png$/);
    if (legacyImage && (request.method === 'GET' || request.method === 'HEAD')) {
      return Response.redirect(new URL(`/images/${legacyImage[1]}.png`, url), 301);
    }

    // Site videos (worker/videos.js): a fixed allow-list of slugs, each mapped
    // to one object in the private evidence bucket. Public, with Range support.
    const videoMatch = url.pathname.match(/^\/videos\/([a-z0-9-]+)$/);
    if (videoMatch) {
      return serveVideo(request, env, videoMatch[1]);
    }

    // Everything else falls through to the static site, served from ./public (see wrangler.jsonc).
    return env.ASSETS.fetch(request);
  },

  // Handles inbound receipt-forwarding email once Cloudflare Email Routing
  // is configured for a real domain (see docs/receipt-ingestion.md — this
  // cannot go live until that domain exists; the handler itself is ready
  // and tested against synthetic messages in the meantime).
  async email(message, env, ctx) {
    return handleIncomingEmail(message, env);
  },

  // Cron trigger (wrangler.jsonc "triggers.crons"): polls connected Gmail
  // accounts for new receipts. Does nothing until Gmail import is
  // configured (GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET /
  // GMAIL_TOKEN_ENCRYPTION_KEY), so it is harmless before then.
  async scheduled(controller, env, ctx) {
    // Dedicated draft trigger: preserve Gmail's external-subrequest budget.
    // Not added to wrangler.jsonc; requires separate production approval.
    if (controller?.cron === PUSH_CRON) {
      if (env.PUSH_ENABLED === 'true') ctx.waitUntil(runPushTick(env));
      return;
    }
    // Daily: recompute the stored Fleet & Fares model (worker/fleet-stats.js).
    // The same daily run then precomputes Austin's Fleet ETA summary
    // (worker/fleet-eta.js; Dallas's runs with TXDMV_CRON below), so that
    // feature needs no trigger of its own and each run stays small.
    if (controller && controller.cron === FLEET_STATS_CRON) {
      ctx.waitUntil(recomputeCityStats(env, controller.scheduledTime || Date.now()));
      ctx.waitUntil(recomputeFareHistory(env, controller.scheduledTime || Date.now()));
      ctx.waitUntil(recomputeFleetHistory(env, controller.scheduledTime || Date.now()));
      ctx.waitUntil(recomputeFleetStats(env).catch(() => {}).then(() => recomputeFleetEta(env, Date.now(), ['austin'])).catch(() => {}));
      // Spotter XP (worker/progression.js): the full reconcile (backfill,
      // discoveries, reversals), then the Community page's daily numbers.
      ctx.waitUntil(reconcileAllXp(env).catch(() => {}).then(() => recomputeCommunitySummary(env)).catch(() => {})
        // The stored leaderboard figures and Social sidebar (D1 read budget,
        // worker/summary-cache.js): refreshed here if stale, so views never aggregate.
        .then(() => leaderboardData(env)).catch(() => {})
        .then(() => socialSidebarData(env)).catch(() => {}));
      // Vehicle timelines (/vehicle/<id>): rebuilt from public records once a day.
      ctx.waitUntil(rebuildVehicleTimelines(env, controller.scheduledTime || Date.now()));
      return;
    }
    // Every 10 minutes (offset from the */10 run): one news step (worker/news.js
    // runNewsTick: the next feed, a few thumbnails, the daily prune).
    if (controller && controller.cron === NEWS_CRON) {
      // Texas DMV backfill (worker/txdmv-activity.js), only while the owner has set
      // the mode to "backfill": at :25 and :55 this tick does one bounded DMV step
      // instead of the news step (each gets the whole invocation's budget). With
      // no backlog left it switches the mode back to "on" and news carries on.
      const minute = new Date(controller.scheduledTime || Date.now()).getUTCMinutes();
      ctx.waitUntil((async () => {
        if (minute === 25 || minute === 55) {
          const mode = await env.TESLA_SESSIONS.get(DMV_MODE_KEY).catch(() => null);
          if (mode === 'backfill') {
            const r = await runDmvStep(env, { source: 'backfill', budget: INVOCATION_SUBREQUESTS - SAFETY_MARGIN - 1 }).catch(() => null);
            if (r && r.worked) return;
            if (r && !r.error && !r.decode_error && r.pending_snapshots === 0 && r.decode_queue_empty) await env.TESLA_SESSIONS.put(DMV_MODE_KEY, 'on').catch(() => {});
          }
        }
        await runNewsTick(env);
      })().catch(() => {}));
      return;
    }
    // Daily: the TxDMV automated-vehicle roster snapshot (worker/txdmv.js).
    if (controller && controller.cron === TXDMV_CRON) {
      // The poll, then ONE bounded DMV activity step (worker/txdmv-activity.js) in
      // whatever subrequest budget the poll left (Workers Free: 50 per invocation,
      // D1 + KV + fetch together). The poll uses ~1 + pages (100 VINs each) + 4.
      ctx.waitUntil(runTxdmvPoll(env).catch(() => null).then(p => {
        const pollUsed = p && p.total ? Math.ceil(p.total / 100) + 5 : 5;
        const budget = INVOCATION_SUBREQUESTS - SAFETY_MARGIN - pollUsed - 7;   // -7: the Dallas Fleet ETA below (measured)
        return budget >= 6 ? runDmvStep(env, { source: 'daily', budget }) : null;
      }).catch(() => {}));
      ctx.waitUntil(recomputeFleetEta(env, Date.now(), ['dallas']).catch(() => {}));
      return;
    }
    ctx.waitUntil(gmail.runScheduledSync(env).catch(() => {}));
    // Sighting photos are kept 30 days (worker/sightings-public.js); a small
    // bounded batch per run, independent of the Gmail sync above.
    ctx.waitUntil(expireSightingPhotos(env).catch(() => {}));
  }
};

// Await the router itself: several routes return a promise directly, so a
// try/catch inside the router would miss their asynchronous rejections.
export default {
  ...worker,
  async fetch(request, env, ctx) {
    try {
      return await worker.fetch(request, env, ctx);
    } catch (error) {
      const path = new URL(request.url).pathname;
      // Never log OAuth query strings, bearer tokens, or provider responses.
      const databaseUnavailable = String(error?.message || '').includes('D1_ERROR');
      console.error('Request failed', {
        method: request.method,
        path,
        dependency: databaseUnavailable ? 'd1' : 'unknown'
      });
      return withCors(Response.json({
        success: false,
        error: databaseUnavailable ? 'database_unavailable' : 'internal_error'
      }, {
        status: databaseUnavailable ? 503 : 500,
        headers: { 'Cache-Control': 'no-store' }
      }), request);
    }
  }
};
