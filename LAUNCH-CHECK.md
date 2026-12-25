# Phase 1 launch check

Reviewed Hero through Info on the production build from main at `54b9655` with the two scene fixes in this PR. To review locally, run `npm ci`, `npm run build`, then `npm start` and open the printed address.

| Check | Device and browser | Result |
| --- | --- | --- |
| Mobile load | M3 Pro MacBook, Chrome 159, 390 × 844 touch viewport, DPR 2, 4× CPU slowdown, 1.6 Mbps down, 150 ms latency | First contentful paint 0.46 s and largest contentful paint 1.79 s in one fresh browser context against localhost. Within the 2.5 s budget in emulation. Hosting and physical phone pending. |
| Frame rate | Same emulated phone | 30.0 rendered fps over four seconds. No physical phone was connected. |
| Laptop frame rate | M3 Pro MacBook, Chrome 159, visible window, 1440 × 900 | 30.0 rendered fps. The same browser scheduled 30.3 animation callbacks/sec on a blank page, 30.1 with all extras and 30.1 with neither. A 60 Hz or faster session is needed to verify the laptop target. |
| Scene behavior | Chrome on the MacBook | Chase switched hands on either side, caught with both hands in the middle, and released. Enter on Say hi triggered the wave. Info navigation focused the Info heading and the character reached its seated pose. Reduced motion held the character, dog and fish stationary during pointer movement. |
| Slow frames and offscreen | Chrome, 390 px viewport | Observed both extras, then only the dog, then neither while the character remained live. While the travelling canvas was outside the viewport the scene frame counter held at 319 over 600 ms, then advanced on return. The fixes observe the rendered layer and include sustained frame gaps of 250 ms or more in the slowdown measurement. |
| Keyboard | Chrome, 390, 768 and 1440 px | Tab reached Info, Say hi, Scroll, Email, LinkedIn and Instagram in order, each with a solid focus outline. |
| Reading order | Chrome accessibility tree | One level-one name, level-two Info, then six level-three subsections. One named character image. Spoken navigation with a screen reader remains untested. |
| Layout and assets | Chrome, 390, 768 and 1440 px | No horizontal overflow or console errors during traversal. All five images decoded. Contact and interest photos fit at each width. |
| Contact destinations | MacBook, markup and HTTP checks | Email uses the approved mailto address. Instagram responded with HTTP 200. LinkedIn returned 999 to the automated request, so the profile landing remains unverified. |
| Other browsers | MacBook | Safari 27.0.1 declined WebDriver because Allow Remote Automation is disabled. The cached Firefox test browser did not establish an automation session. Edge was unavailable. All three remain open. |
| Content and privacy | Phase 1 visitor copy and contact links | No placeholder copy, phone number or home address found. Founder review is still required. |

Pattaraporn, please confirm the education dates **Aug 2016 to Jul 2020** and whether to keep the soft dog photo or supply a higher-resolution original. Recheck the page journey when the Work section lands.
