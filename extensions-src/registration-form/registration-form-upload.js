/**
 * Lazy-loaded direct document upload (Phase 13I). Loaded only when directUpload is on
 * and the shopper selects a file — not part of the main registration-form bundle.
 */
(function () {
  var APPROVEFY_UPLOAD_MAX_CONCURRENT = 3;

  window.__approvefyDirectUploadFactory = function (deps) {
    var getConfig = deps.getConfig;
    var t = deps.t;
    var getCfg = deps.getCfg;
    var readEmbedFormId = deps.readEmbedFormId;
    var isDirectUploadLiveEnabled = deps.isDirectUploadLiveEnabled;
    var mergeFileDataMap = deps.mergeFileDataMap;
    var readFileListValue = deps.readFileListValue;
    var validateSelectedFiles = deps.validateSelectedFiles;
    var renderFileList = deps.renderFileList;
    var getFileDataMap = deps.getFileDataMap;

    var approvefyUploadAttemptToken = null;
    var approvefyUploadAttemptTokenPromise = null;
    var approvefyUploadSlotsInUse = 0;
    var approvefyUploadWaitQueue = [];

    function approvefyResolveUploadFormId() {
      var config = getConfig();
      return (
        (config && config.id && String(config.id).trim()) ||
        (typeof readEmbedFormId === 'function' ? readEmbedFormId() : '') ||
        ''
      );
    }

    function approvefyUploadShopParam() {
      var cfg = getCfg();
      return (window.Shopify && window.Shopify.shop) || (cfg && cfg.shop) || '';
    }

    function approvefyResolveAppProxyBase() {
      var fallback = '/apps/customer-approval';
      var raw = '';
      try {
        raw = String(window.__APPROVEFY_APP_PROXY_BASE__ || '').trim();
      } catch (eProxy) {
        void eProxy;
        raw = '';
      }
      if (!raw) return fallback;
      if (raw.charAt(0) !== '/') raw = '/' + raw;
      if (raw.length > 42 || raw.length < 4) return fallback;
      if (
        raw.indexOf('//') !== -1 ||
        raw.indexOf('..') !== -1 ||
        raw.indexOf('?') !== -1 ||
        raw.indexOf('#') !== -1
      ) {
        return fallback;
      }
      if (!/^\/(?:apps|a|community|tools)\/[A-Za-z0-9_-]{1,30}$/.test(raw)) return fallback;
      return raw;
    }

    function approvefyAppProxyUrl(leaf, query) {
      var path = approvefyResolveAppProxyBase() + '/' + String(leaf || '').replace(/^\/+/, '');
      return query ? path + query : path;
    }

    function approvefyResolveUploadPutUrl(uploadPath, shop, intentId) {
      var expected = approvefyAppProxyUrl('upload-put');
      var path = expected;
      if (typeof uploadPath === 'string') {
        var trimmed = uploadPath.trim().split('?')[0];
        if (trimmed === expected) path = trimmed;
      }
      return (
        path +
        '?shop=' +
        encodeURIComponent(shop) +
        '&intentId=' +
        encodeURIComponent(intentId)
      );
    }

    function approvefyAcquireUploadSlot() {
      return new Promise(function (resolve) {
        if (approvefyUploadSlotsInUse < APPROVEFY_UPLOAD_MAX_CONCURRENT) {
          approvefyUploadSlotsInUse++;
          resolve();
          return;
        }
        approvefyUploadWaitQueue.push(resolve);
      });
    }

    function approvefyReleaseUploadSlot() {
      approvefyUploadSlotsInUse = Math.max(0, approvefyUploadSlotsInUse - 1);
      var next = approvefyUploadWaitQueue.shift();
      if (next) {
        approvefyUploadSlotsInUse++;
        next();
      }
    }

    function ensureAttemptToken() {
      if (!isDirectUploadLiveEnabled()) return Promise.resolve(null);
      if (approvefyUploadAttemptToken) return Promise.resolve(approvefyUploadAttemptToken);
      if (approvefyUploadAttemptTokenPromise) return approvefyUploadAttemptTokenPromise;
      var formId = approvefyResolveUploadFormId();
      var shop = approvefyUploadShopParam();
      if (!formId || !shop) return Promise.reject(new Error('missing_form'));
      approvefyUploadAttemptTokenPromise = fetch(
        approvefyAppProxyUrl('upload-attempt', '?shop=' + encodeURIComponent(shop)),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ formId: formId }),
        },
      )
        .then(function (r) {
          return r.json().then(function (d) {
            return { ok: r.ok, data: d };
          });
        })
        .then(function (res) {
          approvefyUploadAttemptTokenPromise = null;
          if (!res.ok || !res.data || !res.data.ok || !res.data.attemptToken) {
            throw new Error((res.data && res.data.error) || 'attempt_failed');
          }
          approvefyUploadAttemptToken = String(res.data.attemptToken);
          return approvefyUploadAttemptToken;
        })
        .catch(function (err) {
          approvefyUploadAttemptTokenPromise = null;
          throw err;
        });
      return approvefyUploadAttemptTokenPromise;
    }

    function approvefyUploadJsonPost(proxyPath, payload) {
      var shop = approvefyUploadShopParam();
      var headers = { 'Content-Type': 'application/json' };
      if (approvefyUploadAttemptToken) {
        headers['X-Approvefy-Attempt-Token'] = approvefyUploadAttemptToken;
      }
      return fetch(proxyPath + '?shop=' + encodeURIComponent(shop), {
        method: 'POST',
        headers: headers,
        credentials: 'same-origin',
        body: JSON.stringify(payload || {}),
      }).then(function (r) {
        return r.json().then(function (d) {
          return { ok: r.ok, status: r.status, data: d };
        });
      });
    }

    function approvefyXhrUpload(url, method, file, headers, onProgress, xhrHolder) {
      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        if (xhrHolder) xhrHolder._xhr = xhr;
        xhr.open(method || 'PUT', url, true);
        if (headers) {
          Object.keys(headers).forEach(function (hk) {
            xhr.setRequestHeader(hk, headers[hk]);
          });
        }
        xhr.upload.onprogress = function (e) {
          if (onProgress && e && e.lengthComputable) onProgress(e.loaded, e.total);
        };
        xhr.onload = function () {
          if (xhr.status >= 200 && xhr.status < 300) resolve(xhr);
          else reject(new Error('upload_http_' + xhr.status));
        };
        xhr.onerror = function () {
          reject(new Error('upload_network'));
        };
        xhr.onabort = function () {
          reject(new Error('upload_aborted'));
        };
        xhr.send(file);
      });
    }

    function cancelIntent(intentId) {
      if (!intentId || !isDirectUploadLiveEnabled() || !approvefyUploadAttemptToken) {
        return Promise.resolve();
      }
      return approvefyUploadJsonPost(approvefyAppProxyUrl('upload-cancel'), { intentId: intentId }).catch(
        function () {},
      );
    }

    function approvefySetZoneUploadProgress(zone, phase, pct) {
      var progressWrap = zone.querySelector('.custom-file-upload-progress');
      var progressBar = zone.querySelector('.custom-file-upload-progress-bar');
      var progressText = zone.querySelector('.custom-file-upload-progress-text');
      if (!progressWrap || !progressBar || !progressText) return;
      if (phase === 'hide') {
        progressWrap.style.display = 'none';
        progressBar.style.width = '0%';
        return;
      }
      progressWrap.style.display = 'block';
      var p = typeof pct === 'number' ? Math.min(100, Math.max(0, pct)) : 0;
      progressBar.style.width = p + '%';
      var label =
        phase === 'verifying'
          ? t('uploadVerifying') || 'Verifying upload…'
          : phase === 'complete'
            ? t('uploadComplete') || 'Upload complete'
            : t('uploadProgress') || 'Uploading';
      progressText.textContent = label + (phase === 'verifying' ? '' : ' ' + p + '%');
    }

    function uploadSingleFile(file, fieldName, zone, entryRef, onEntryUpdate) {
      var pendingIntentId = null;
      return ensureAttemptToken()
        .then(function () {
          return approvefyAcquireUploadSlot();
        })
        .then(function () {
          return approvefyUploadJsonPost(approvefyAppProxyUrl('upload-authorize'), {
            formId: approvefyResolveUploadFormId(),
            fieldKey: fieldName,
            declaredMimeType: file.type || 'application/octet-stream',
            declaredByteSize: file.size,
            originalFilename: file.name,
          });
        })
        .then(function (authRes) {
          if (!authRes.ok || !authRes.data || !authRes.data.ok) {
            throw new Error((authRes.data && authRes.data.error) || 'authorize_failed');
          }
          var data = authRes.data;
          pendingIntentId = data.intentId;
          entryRef._pendingIntentId = pendingIntentId;
          onEntryUpdate();
          var transport = data.transport;
          if (transport === 'local_app_proxy' && data.uploadPath) {
            var putUrl = approvefyResolveUploadPutUrl(
              data.uploadPath,
              approvefyUploadShopParam(),
              pendingIntentId,
            );
            var putHeaders = {
              'Content-Type': file.type || 'application/octet-stream',
              'X-Approvefy-Attempt-Token': approvefyUploadAttemptToken,
            };
            return approvefyXhrUpload(
              putUrl,
              'PUT',
              file,
              putHeaders,
              function (loaded, total) {
                entryRef._uploadState = 'uploading';
                var denom = total || file.size || 1;
                entryRef._uploadPct = Math.min(100, Math.round((loaded / denom) * 100));
                approvefySetZoneUploadProgress(zone, 'upload', entryRef._uploadPct);
                onEntryUpdate();
              },
              entryRef,
            );
          }
          if (data.signedUrl) {
            var signedHeaders = {
              'Content-Type': file.type || 'application/octet-stream',
              'x-upsert': 'false',
            };
            if (data.token) signedHeaders.Authorization = 'Bearer ' + data.token;
            return approvefyXhrUpload(
              data.signedUrl,
              'PUT',
              file,
              signedHeaders,
              function (loaded, total) {
                entryRef._uploadState = 'uploading';
                var denomSigned = total || file.size || 1;
                entryRef._uploadPct = Math.min(100, Math.round((loaded / denomSigned) * 100));
                approvefySetZoneUploadProgress(zone, 'upload', entryRef._uploadPct);
                onEntryUpdate();
              },
              entryRef,
            );
          }
          throw new Error('unknown_transport');
        })
        .then(function () {
          entryRef._uploadState = 'verifying';
          entryRef._uploadPct = 100;
          approvefySetZoneUploadProgress(zone, 'verifying', 100);
          onEntryUpdate();
          return approvefyUploadJsonPost(approvefyAppProxyUrl('upload-verify'), {
            intentId: pendingIntentId,
          });
        })
        .then(function (vr) {
          if (!vr.ok || !vr.data || !vr.data.ok) {
            throw new Error((vr.data && vr.data.error) || 'verify_failed');
          }
          entryRef._uploadState = 'complete';
          entryRef.intentId = pendingIntentId;
          delete entryRef._pendingIntentId;
          delete entryRef._xhr;
          delete entryRef._uploadPct;
          delete entryRef._sourceFile;
          onEntryUpdate();
        })
        .catch(function (err) {
          entryRef._uploadState = 'error';
          delete entryRef._xhr;
          onEntryUpdate();
          if (pendingIntentId) void cancelIntent(pendingIntentId);
          throw err;
        })
        .finally(function () {
          approvefyReleaseUploadSlot();
        });
    }

    function handleFileSelectDirect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      var fileDataMap = getFileDataMap();
      if (errorDiv) {
        errorDiv.style.display = 'none';
        errorDiv.textContent = '';
      }
      var fileList = files && files.length ? (Array.isArray(files) ? files : [files]) : [];
      if (!fileList.length) return;
      var existing = fileDataMap[fieldName];
      var valid = validateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing);
      if (!valid || !valid.length) return;
      var existingArr = readFileListValue(fieldName);
      var placeholders = valid.map(function (f) {
        return {
          name: f.name,
          type: f.type,
          size: f.size,
          _uploadState: 'uploading',
          _uploadPct: 0,
          _sourceFile: f,
        };
      });
      var combined = existingArr.concat(placeholders).slice(0, maxCount);
      mergeFileDataMap(fieldName, combined, maxCount);
      renderFileList(zone, fieldName);
      approvefySetZoneUploadProgress(zone, 'upload', 0);
      var input = zone.querySelector('input[type="file"]');
      if (input) input.value = '';

      var pending = 0;
      placeholders.forEach(function (ph) {
        pending++;
        var entryRef = ph;
        var sourceFile = ph._sourceFile;
        uploadSingleFile(sourceFile, fieldName, zone, entryRef, function () {
          renderFileList(zone, fieldName);
        })
          .then(function () {
            pending--;
            if (pending <= 0) approvefySetZoneUploadProgress(zone, 'hide');
          })
          .catch(function () {
            pending--;
            var failMsg = t('uploadVerifyFailed') || 'Upload verification failed.';
            if (errorDiv) {
              errorDiv.textContent = failMsg;
              errorDiv.style.display = 'block';
            }
            if (pending <= 0) approvefySetZoneUploadProgress(zone, 'hide');
          });
      });
    }

    return {
      ensureAttemptToken: ensureAttemptToken,
      uploadSingleFile: uploadSingleFile,
      cancelIntent: cancelIntent,
      handleFileSelectDirect: handleFileSelectDirect,
      getAttemptToken: function () {
        return approvefyUploadAttemptToken;
      },
    };
  };
})();