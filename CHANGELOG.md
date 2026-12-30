# Change Log
All notable changes to this project will be documented in this file.

## [3.4.1] 30th December 2026
- Added on-click modes for Picture-in-Picture (PiP) Web Popups: show controls, trigger the redirection action, or expand the window.
- Added an option to close PiP Web Popups when the page URL changes.
- Fixed PiP Web Popups following the cursor after a drag is released outside the window.
- Fixed the Run JS action not working in PiP Web Popups created from the dashboard.

## [3.4.0] 29th December 2026
- Visual Editor now runs only in server-session mode (`ctBuilderV2`, `ctPreviewV2`); the legacy `ctBuilder`, `ctBuilderPreview` and `ctBuilderSDKCheck` modes are removed. Requires the matching dashboard release.
- Custom HTML and Web Popup previews now exchange messages only with the window that opened them: a CleverTap dashboard, or for Web Popup previews also the site itself.
- Visual Editor edit and preview keep the page's hash route, so hash-routed sites open on the right page.
- Visual Editor server errors are now shown for previews too, with clearer messages.
- Fixed Web Popup preview stopping SDK initialisation when the page has no referrer.
- Fixed duplicate Web Popup impressions when a campaign qualifies on multiple pages before being displayed.
- Fixed URL parameter handling for URLs with fragments (`#`).

## [3.3.1] 24th November 2026
- Added server-side session support for Visual Editor (auth via signed handle; save/preview via LC APIs).
- Added debug mode for qualified campaigns.

## [3.3.0] 19th November 2026
- Account-scoped storage keys and cookies are now named `KEY:{accountId}` (e.g. `WZRK_G:{accountId}`) instead of `{accountId}:KEY`, so allow-lists matching `WZRK_*` keep working. Existing data in either older format is migrated automatically.

## [3.2.1] 15th November 2026
- Fixed ARP not updating the identified profile id (j) after login.

## [3.2.0] 10th November 2026
- Added `CleverTap.removeStaleInstances()` to clear SDK storage of inactive accounts.
- Migrated existing accounts' un-prefixed storage keys to account-scoped keys.
- Fixed multi-instance bugs: campaign data, profile, ARP and discarded events are now read from and saved to each instance's own storage.
- Resolved circular dependencies between SDK modules.

## [3.1.2] 2nd November 2026
- Fixed the global "per day" Web Popup limit not being enforced.

## [3.1.1] 26th October 2026
- Raise Notification Viewed event per carousel slide in Web Native Display.

## [3.1.0] 13th October 2026
- Capped WZRK_L backup queue at 2MB and dropped backups older than 3 days to prevent localStorage bloat.
- Added 'Recommendations' support for Web channels(Web Popup, Web Native Display,Web Inbox).

## [3.0.3] 7th September 2026
- Fixed the frequency capping logic.

## [3.0.2] 1st September 2026
- Fixed the multi-instance handling for email subscribe.

## [3.0.1] 31st August 2026
- Updated the local forage url in service worker

## [3.0.0] 14th August 2026
- Added Exponential backoff retry mechanism for failed requests.
- Added Multi-instance support.
- Added locale to 'af' object. 
- Empty string handling in user properties.

## [2.7.5] 30th July 2026
- Dropping the discarded event data from requests

## [2.7.4] 14th July 2026
- Updated the src for wzrk dialog needed for web push

## [2.7.3] 10th July 2026
- Added handling for discarded events.

## [2.7.2] 4th June 2026
- Added the method getVariants() to fetch A/B test variants.

## [2.7.1] 18th May 2026
- Fixed the 'Times per Ever' delivery preference handling.

## [2.7.0] 7th May 2026
- Introduces the new PIP template in 'Web Popup'.

## [2.6.4] 4th May 2026
- Added support for exit intent in advanced web popup template.

## [2.6.3] 22nd April 2026
- Dismiss Popup on SPA logic fix
- Progressive muting for churned customers

## [2.6.2] 13th April 2026
- Added color scheme for handling background in Adv Builder Web Popup

## [2.6.1] 2nd April 2026
- Added support for legacy browsers
- Dismiss active Web Popups on SPA route change

## [2.6.0] 18th Mar 2026 
- Added support for CommonJS, ES, AMD, IIFE and SystemJS build formats.

## [2.5.5] 26th Feb 2026 
- Added support for remote interaction for Web Popups, Native Display and Inbox on TV platforms. 

## [2.5.4] 19th Feb 2026 
- Added Clevertap Custom Id Support in On User Login. 

## [2.5.3] 16th Feb 2026
- Fixed repeated geolocation permission prompt on every page navigation in Safari. The SDK now caches the user's accept/deny response in localStorage, preventing redundant prompts.

## [2.5.2] 3rd Feb 2026 
- Added srcset and sizes attribute support for image in visual editor.

## [2.5.1] 30 Jan 2026
- Fixed the campaign delivery triggers logic

## [2.5.0] 29th Jan 2026
- Fetch api and encryption support

## [2.4.0] 27 Jan 2026
- Added Nested object support in profile and event properties.

## [2.3.4] 12th Dec 2025
- Fixed the issue where interval was not cleared in web native display.

## [2.3.3] 25th Nov 2025
- WP & WND Session Count Reset on Session Change
- Cookie management with domain specification support in StorageManager

## [2.3.2] 19th Nov 2025
- Improved Runtime Exceptions Security Issues

## [2.3.1] 13th Nov 2025
- Fixed the issue where interval was not cleared in visual editor.

## [2.3.0] 10th Sept 2025
- Introduced list reordering in Web Native Display - Visual Editor.

## [2.2.2] 9th Sept 2025
- Fixed handling of safari web push notifications in iPhone.

## [2.2.1] 1st Sept 2025
- Added handling for close icon in web popup image only template.

## [2.2.0] 26th August 2025
- Added Isolate Sub-Domain flag in init fn.

## [2.1.2] 22nd August 2025
- Fixed the request handling flow for multi User Login.

## [2.1.1] 20th August 2025
- Exit Intent Fixes 

## [2.1.0] 20th August 2025
- Multi-page support in web native display Visual Editor.
- Introduced preview in 'Advanced Web-popup Builder' in 'Web Popup'.
- Exit Intent Fix to show once per unique lc event

## [2.0.1] 7th August 2025
- Corrected click actions for web popup image only template
- Bug Fix for Web Popup Exit Intent 

## [2.0.0] 22nd July, 2025
- Added Delivery Preference Support for Web Popups & Web Native Displays
- Enabled dismissSpamControl to true by default
- Refactored campaignHouseKeeping and Logger 
- Added Migration Mechanism for old local CAMP data to the new format
- Refactored logger to support singleton pattern
- Added deliveryTriggers to notification callback object.

## [1.17.1] 15th July 2025
- Added retry mechanism for web native display

## [1.17.0] 8th July 2025
- Added changes to support personalisation in 'Advanced Web-popup Builder' in 'Web Popup'.
- Sending Origin details for domain whitelisting 

## [1.16.2] 3rd July 2025
- Introduces the new templates 'Advanced Web-popup Builder' in 'Web Popup'.

## [1.16.1] 1st July 2025
- Removed URL check from Visual Editor rendering

## [1.16.0] 27th June 2025
- Added Support for Accessiblity in Soft Prompt
- Fix for Exit Intent Issue

## [1.15.3] 28nd May, 2025
- Stricter Origin Checks for postMessage communication

## [1.15.2] 22nd May, 2025
- Added origin check in postMessage for solve XSS vulnerability

## [1.15.1] 20th May, 2025
- Bug fix for Webpopup Preview

## [1.15.0] 13th May, 2025
- Added Clevertap Custom Id Support
- Added Public API `getAllQualifiedCampaignDetails` for debugging purpose

## [1.14.4] 24th Apr, 2025
- Updated rendering logic for Web Native Display Custom Html Template.

## [1.14.3] 16th Apr, 2025
- Corrected the addScriptTo call to prevent wrong arguments

## [1.14.2] 14th Apr, 2025
- Added support for scripts tags in Web Native Display Custom Html Template.
- Better guarding mechanism for postMessage

## [1.14.1] 9th Apr, 2025
- Added support for scripts tags in Web Native Display Visual Editor Template.

## [1.14.0] 24th Mar, 2025
- Added JSON and File Vars Support

## [1.13.7] 19th Mar, 2025
- Added option to close image only popup on click action

## [1.13.6] 13th Mar, 2025
- Fixed Overlay issue for soft prompt

## [1.13.5] 7th Mar, 2025
- Added Null Checks for Web Native Campaigns Utils
- Fixed WebInbox Runtime Issues
- Skipped WebInbox Retries when config not present
- Native Display KV_Pair Custom Event Paylaod Backward Compatibility
- Enhanced session storage check for WZRK_D with fallback and error handling.


## [1.13.4] 7th Mar, 2025
- Added support to preview html for custom native html
- Fixed white background around web-popup

## [1.13.3] 5th Mar, 2025
- Web Native Display - Campaign Priority Support

## [1.13.2] 5th Mar, 2025
- Deprecated notification.enable api, using notification.push api for rendering new prompt
- Bug fixes/enhancements like clevertap not initialised, race conditions etc
- Vapid migration and APNS support for new soft prompt

## [1.13.1] 21st Feb, 2025
- Added search parameter ctActionMode to handle all url query parameter

## [1.13.0] 19th Feb, 2025
- Added encryption support for PII data
- Fixed: Jio XSS issue in web popup

## [1.12.1] 28th Jan, 2025
- Added WebNative Custom Html and Json templates Support
- Fixed duplicate session issue for extremely slow networks
- Support for Change Log in Visual Builder
- Support for insert elements in Visual Builder
- Added Check for Soft prompt to not show if already exists
- Added Check before events & notifications push for AccountId
- Changed setOffline to process events if state changes
- Fixed SPA unviewed badge issue

## [1.12.0] 27th Jan, 2025
- Added Support for Vapid Web Push for Safari Mac
- Added Support for Web Push on Safari IOS 
- Fixed Browser Identification methods
- Fixed mobile issue marking all messages as read; added sticky header to web inbox.
- Improved PWA route detection for browser back/forward buttons.
- Optimized badge updates in SPA with delayed DOM checks on route changes.

## [1.11.16] 20nd Jan, 2025
- Fixed Web Inbox Notification for SPA route changes

## [1.11.15] 14th Jan, 2025
- Fixed Custom Web Inbox Init issue

## [1.11.14] 17th Dec, 2024
- Fixed Custom Web Inbox APIs

## [1.11.13] 12th Dec, 2024
- Fixed web push soft prompt bug

## [1.11.12] 11th Dec, 2024
- Initialize Web Inbox on document readyState complete

## [1.11.11] 3rd Dec, 2024
- Support for Personalisation in HTML & JSON for Visual Editor

## [1.11.10] 22nd Nov, 2024
- Fixed Web Popup Stale Nodes Cleanup

## [1.11.9] 14th Nov, 2024
- Fixed delete & read web-inbox messages for custom inbox

## [1.11.8] 13th Nov, 2024
- Fixed anti-flicker for visual editor 
- Fixed White Background issue in Web Popup

## [1.11.7] 11th Nov, 2024
- Fixed saving/fetching inbox messages for custom inbox
- Added undefined check for 'Notification' in web push

## [1.11.6] 04th Nov, 2024
- Fix for Checking Web Inbox when inbox Node becomes stale

## [1.11.5] 30th Oct, 2024
- Added support for personalisation in visual editor

## [1.11.4] 24th Oct, 2024
- Fix for gender values. Have removed frontend validation

## [1.11.3] - 17 Oct, 2024
- Support for new payload structure of Visual Editor
- Moved version check of SDK to Dashboard

## [1.11.2] - 17 Oct, 2024
- Fixes a bug where Web Popup Campaign was not working if other iframes present on DOM.

## [1.11.1] - 16 Oct, 2024
- Fixes a bug where delay was not working for Web Popup Campaigns

## [1.11.0] - 14 Oct, 2024
- Adds Additional triggers and clicks handling for Web Popup template
- Adds a fix for account id undefined for visual editor
- Adds a fix for css in soft prompt

## [1.10.1] - 8 Oct, 2024
- Adding a fix for the version check in visual editor

## [1.10.0] - 8 Oct, 2024
- Adds new api to handle rendering of customized web push prompt

## [1.9.6] - 23 Sept, 2024
- Shopify support for visual builder

## [1.9.5] - 23 Sept, 2024
- Elimninates the use for migration service worker.

## [1.9.4] - 18 Sept, 2024
- Added anti flicker solution for visual editor

## [1.9.3] - 16 Sept, 2024
- Fixes a bug where multivalue feature was giving error.

## [1.9.2] - 4 Sept, 2024
- Sending SDK and account ID via post message

## [1.9.1] - 29 Aug, 2024
- Added origin check in Visual Editor template.

## [1.9.0] - 31 July, 2024
- Renamed the template 'In Page Customisation' to 'Visual Editor'.
- Introduces Basic(Form) editor in 'Visual Editor'.

## [1.8.3] - 10 July, 2024
- Fixes an issue where contentDocument was not getting accessed for Web Popups as iframe wasn't ready.

## [1.8.2] - 18 June, 2024
- Fixes an issue in getLocation function where the location data was not sent in requests.
- Exposes a method getSDKVersion

## [1.8.1] - 14 June, 2024
- Fixes an issue with Preview of webpopups related XSS changes.

## [1.8.0] - 12 June, 2024
- Introduces the new templates 'In Page Customisation' in 'Web Native Display'.

## [1.7.6] - 11 June, 2024
- Adds Iframe sandboxing for enhanced security against cross-site scripting (XSS) vulnerabilities.

## [1.7.5] - 28 May, 2024
- Fixes a issue Banner and carousel templates regarding background color.

## [1.7.4] - 17 May, 2024
- Fixes a issue in path for installation of Service worker for shopify.

## [1.7.3] - 3 Apr, 2024
- Fixes a issue in release pipeline of Service worker.

## [1.7.2] - 2 Apr, 2024
- Fixes a bug in service worker file having deeplink issue

## [1.7.1] - 1 Apr, 2024
- Fixes a bug where clevertap script was not working due to dependency added for PE
- Fixes a bug where setMultiValue was not working

## [1.7.0] - 27 Mar, 2024
- Product experiences in Web SDK
- Carousel preview bug fix

## [1.6.10] - 17 Jan, 2024
- Fixes a bug related to Web Inbox rendering on mobile browser

## [1.6.9] - 6 Dec, 2023
- Adds public method markReadInboxMessagesForIds.
- Adds public method setLibrary to set the Flutter version.
- Fixes a bug related to Web Inbox scroll.
- Triggers an event to manage inline script errors related to Content Security Policy.

## [1.6.8] - 9 Nov, 2023
- Adds handling for email unsubscribe.

## [1.6.7] - 20 Oct, 2023
- Fixes a bug related to Web Inbox preview.
- Fixed a bug related to Web Popup ImageOnly resizing.
- Adds the debug flag in requests when log level is 3 for Integration Debugger.
- Adds handling for Web Popup Drag and Drop template.

## [1.6.6] - 13 Sept, 2023
- Fixes a bug related to Interstitial and ImageOnly campaign coexistance
- Fixed a bug where dismiss spam control was not working for campaigns created with delay.

## [1.6.5] - 24 Aug, 2023
- Fixes a bug related to sequence of message in Web Inbox
- Adds the parameter for location.protocol in page request

## [1.6.4] - 27 Jul, 2023
- Fixes a bug related to updating the WZRK_G on onUserLogin.
- Updated WZRK_G cookie expiry to 1 year.

## [1.6.3] - 8 Jul, 2023
- Adds support to store Web Inbox messages per user.

## [1.6.2] - 21 Jun, 2023
- Fixes a bug that causes the Web Inbox campaign to fail rendering upon page load, and ensures that the campaign limit for the inbox is correctly enforced.
- Fixes a bug in the Web Popup Image-only campaign, preventing the popup from scrolling along with the page.
- Fixes a bug where cpg (current page) was inaccurately sent during page transitions.

## [1.6.1] - 13 Jun, 2023
- Fixes a bug related to updating the WZRK_CAMP cookie for Web Popup Image Only campaigns.
- Fixes a bug that causes an 'Uncaught TypeError' when attempting to access the WZRK_CAMP cookie.

## [1.6.0] - 23 May, 2023
- Introduces frequency caps for 'Web Inbox' channel.
- Contains a bug which caused an 'Uncaught TypeError' when attempting to access the WZRK_CAMP cookie. Please update to v1.6.1

## [1.5.2] - 8 May, 2023
- Fixes Web Popup Image Only frequency capping
- Updates divId for Web Native Display Banner and Carousel 

## [1.5.1] - 6 Apr, 2023
- Fixes issue for Web Inbox where DOM was not loaded during searching inbox-selector.

## [1.5.0] - 24 Mar, 2023
- Introduces the new templates 'Image Only' in 'Web pop up'.

## [1.4.2] - 15 Mar, 2023
- Fixes repeated firing of requests from processBackupEvents functionality
- Updates Charged Item count limit to 50
- Fixes Notification rendering in accordance to Delivery preferences

## [1.4.1] - 28 Feb, 2023
- Fixes banner and carousel loading
- Fixes Web Inbox UI

## [1.4.0] - 31 Jan, 2023
- Introduces the new "Web Inbox" channel
- Fixes issue for addMultiValue where property can be added for anonymous profile
- Adds user's location handling by setting latitude and longitude.

## [1.3.5] - 23 Dec, 2022
- Fixes cases where a requests were processed twice from cache
- Multiple On User Login requests can be fired consequtively.
- Dynamic image dimensions for web carousel
- Adds offline mode, where events can be queued and sent at a desired time later
## [1.3.4] - 1 Dec, 2022
- Fixes cases where multiple request can be fired without a gcookie.

## [1.3.3] - 16 Nov, 2022
- Adds mouse cursor as pointer in the banner html
- Adds dynamic height for banner campaigns.
- Adds a minimum width of 480px for the source element in mobile devices.
- Fixes a bug where multiple profiles were created on a slow network due to multiple requests being fired without a gcookie.

## [1.3.2] - 10 Oct, 2022
- Adds 'tries' to url params for logging purpose.
- Fixed a bug where dismiss spam control was not working for web pop up interstitial campaign.
- Renamed methods for DC from 'Direct Call' to 'Signed Call'.

## [1.3.1] - 27 Sept, 2022
- Fixed a bug where request were sent though optOut was true.
- Fixed a bug where multiple GUID were generated in slow network.

## [1.3.0] - 26 Aug, 2022
- Introduces custom HTML click tracking in Web pop up and Web exit intent.
- Adds public methods to increment/decrement values set via User profile properties.
- Adds public methods to handle multi values set via User profile properties.
- Adds flag to dismiss spam control for Web pop up and Web exit intent.
- Introduces the new templates for banner and carousel in "Web Native Display”.
- Fixed a bug where Push Unregistered event was getting triggered even when token was not available.

## [1.2.1] - 11 Aug, 2022
- Fixed a bug where useIP value was not getting updated.
- Event name updated to "CT_web_native_display" for key-value templates.

## [1.2.0] - 28 Jun, 2022
- Introduces the new "Web Personalization" channel with support for key-value templates.
- Adds new method renderNotificationViewed to capture Notification Viewed events.
- Adds new method renderNotificationClicked to capture Notification Clicked events.
- Adds analytics support for upcoming CleverTap Direct Call Web SDK.

## [1.1.3] - 14 Jun, 2022
- Fixed a bug where multiple CleverTap IDs were generated due to a variable name mismatch.

## [1.1.2] - 27 Dec, 2021
- Fixed a bug where trim method was used for non string values.

## [1.1.1] - 13 Dec, 2021
- Fixed a bug where default region was prefixed for custom domain.

## [1.1.0] - 1 Dec, 2021
- Adds new Public API to record Notification Clicked Event for Custom Web Popups
- Handle Shopify websites for serviceworker registration ready state
- Use `clevertap-prod.com` instead of `wzrkt.com` as endpoint
- Fixed a bug where the push token wasn't being transfered/registered right after a new user logs in.
- Fixed a bug where the useIP flag value being not considered.
- Fixed a bug where the service worker was never ready when it wasn't at root location.

## [1.0.0] - 22 Apr, 2021
We are super excited to announce the launch of `CleverTap Web SDK`.
This release is fully compatible with the existing `a.js` provided by CleverTap for web analytics and engagement.

### Added
 - Support page tracking for Single Page Applications (SPA).
 - Bypass adblockers by specifying endpoint of your proxy server.
