/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "2060f654d52b323bc1c53b4eb94daa62"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ccc8b4c77532d6af726b32d9fac285c1"
  }, {
    "url": "pwa-192x192.png",
    "revision": "94258f9bec06e3edc4bd75dd1cad0bdf"
  }, {
    "url": "index.html",
    "revision": "bc717d30a6d4dd8b5bf687469bc37450"
  }, {
    "url": "icon.svg",
    "revision": "c67d7ca8812f53cb0323d6332fceec78"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "037878b43fa0141fac45aa2c367c6d86"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-Bw1sjnWc.js",
    "revision": null
  }, {
    "url": "assets/web-BoQhg6Ud.js",
    "revision": null
  }, {
    "url": "assets/web-BCNISNrE.js",
    "revision": null
  }, {
    "url": "assets/trending-up-DKQRCGcR.js",
    "revision": null
  }, {
    "url": "assets/pencil-DQ-PryuK.js",
    "revision": null
  }, {
    "url": "assets/index-Bqoo-qbm.js",
    "revision": null
  }, {
    "url": "assets/index-BAxFKdF6.css",
    "revision": null
  }, {
    "url": "assets/clock-BpSjaTpM.js",
    "revision": null
  }, {
    "url": "assets/WorkspacesView-COzzOCrN.js",
    "revision": null
  }, {
    "url": "assets/TransactionsView-mcGOhilT.js",
    "revision": null
  }, {
    "url": "assets/ProfileSettingsView-C4EJ_7Oo.js",
    "revision": null
  }, {
    "url": "assets/FinanceAIView-DQHhP4O8.js",
    "revision": null
  }, {
    "url": "assets/DashboardView-GSq1MvSd.js",
    "revision": null
  }, {
    "url": "assets/BudgetsAndCategoriesView-BNtnXKyN.js",
    "revision": null
  }, {
    "url": "assets/ApprovalsView-Bo9FFnwt.js",
    "revision": null
  }, {
    "url": "assets/AccountsView-Blca7PAq.js",
    "revision": null
  }, {
    "url": "assets/aistudio/image_e11c80fa.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_ae8d1576.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_9648f8c4.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_3895adcc.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "037878b43fa0141fac45aa2c367c6d86"
  }, {
    "url": "icon.svg",
    "revision": "c67d7ca8812f53cb0323d6332fceec78"
  }, {
    "url": "pwa-192x192.png",
    "revision": "94258f9bec06e3edc4bd75dd1cad0bdf"
  }, {
    "url": "pwa-512x512.png",
    "revision": "ccc8b4c77532d6af726b32d9fac285c1"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "2060f654d52b323bc1c53b4eb94daa62"
  }, {
    "url": "manifest.webmanifest",
    "revision": "09da3fe24d6dc495fa31e4751e0d4695"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
