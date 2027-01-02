    var fileDataMap = {};
    var approvefyDirectUploadImpl = null;
    var approvefyDirectUploadModulePromise = null;

    function approvefyIsMetadataOnlyFileSimulation() {
      if (isShopifyDesignMode()) return true;
      try {
        var qs = new URLSearchParams(window.location.search || '');
        if (qs.get('themeEditorPreview') === '1') return true;
        if (qs.get('approvefyTestMode') === '1' || qs.get('isPreview') === '1') return true;
      } catch (eSimQs) {
        void eSimQs;
      }
      if (window.__APPROVEFY_TEST_MODE === true || window.__APPROVEFY_PREVIEW_MODE === true) return true;
      return false;
    }

    function approvefyDirectUploadLiveEnabled() {
      return !!(config && config.directUpload === true) && !approvefyIsMetadataOnlyFileSimulation();
    }

    function approvefyFormHasFileUploadZones() {
      try {
        return !!(form && form.querySelectorAll('.custom-file-upload-zone').length > 0);
      } catch (eZones) {
        void eZones;
        return false;
      }
    }

    function approvefyDirectUploadDeps() {
      return {
        getConfig: function () {
          return config;
        },
        t: t,
        getCfg: function () {
          return cfg;
        },
        readEmbedFormId: readEmbedFormId,
        isDirectUploadLiveEnabled: approvefyDirectUploadLiveEnabled,
        getFileDataMap: function () {
          return fileDataMap;
        },
        mergeFileDataMap: approvefyMergeFileDataMap,
        readFileListValue: approvefyReadFileListValue,
        validateSelectedFiles: approvefyValidateSelectedFiles,
        renderFileList: renderFileList,
      };
    }

    function approvefyInstantiateDirectUploadImpl() {
      if (approvefyDirectUploadImpl) return approvefyDirectUploadImpl;
      if (typeof window.__approvefyDirectUploadFactory !== 'function') return null;
      approvefyDirectUploadImpl = window.__approvefyDirectUploadFactory(approvefyDirectUploadDeps());
      return approvefyDirectUploadImpl;
    }

    function approvefyLoadDirectUploadModule() {
      if (!approvefyDirectUploadLiveEnabled() || !approvefyFormHasFileUploadZones()) {
        return Promise.reject(new Error('direct_upload_unavailable'));
      }
      var existing = approvefyInstantiateDirectUploadImpl();
      if (existing) return Promise.resolve(existing);
      if (approvefyDirectUploadModulePromise) return approvefyDirectUploadModulePromise;
      var url = typeof window.__APPROVEFY_UPLOAD_JS_URL === 'string' ? window.__APPROVEFY_UPLOAD_JS_URL.trim() : '';
      if (!url) return Promise.reject(new Error('upload_module_url_missing'));
      approvefyDirectUploadModulePromise = approvefyLoadScriptOnce(url).then(function (ok) {
        if (!ok) {
          approvefyDirectUploadModulePromise = null;
          throw new Error('upload_module_load_failed');
        }
        var impl = approvefyInstantiateDirectUploadImpl();
        if (!impl) throw new Error('upload_factory_missing');
        return impl;
      });
      return approvefyDirectUploadModulePromise;
    }

    function approvefyMergeFileDataMap(fieldName, combined, maxCount) {
      if (!combined.length) {
        delete fileDataMap[fieldName];
      } else if (combined.length === 1) {
        fileDataMap[fieldName] = combined[0];
      } else {
        fileDataMap[fieldName] = combined.slice(0, maxCount);
      }
    }

    function approvefyReadFileListValue(fieldName) {
      var value = fileDataMap[fieldName];
      return Array.isArray(value) ? value.slice() : value ? [value] : [];
    }

    function approvefySerializeFileEntry(item) {
      if (!item || typeof item !== 'object') return item;
      var out = { name: item.name, type: item.type, size: item.size };
      if (item.intentId) out.intentId = item.intentId;
      if (item.data) out.data = item.data;
      return out;
    }

    function approvefySerializeFileFieldValue(value) {
      if (Array.isArray(value)) return value.map(approvefySerializeFileEntry);
      return approvefySerializeFileEntry(value);
    }

    function approvefyFileFieldValueEmpty(value) {
      if (value == null) return true;
      var list = Array.isArray(value) ? value : [value];
      if (!list.length) return true;
      if (approvefyDirectUploadLiveEnabled()) {
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || !item.intentId) return true;
        }
      }
      return false;
    }

    function approvefyHasBlockingUploads() {
      if (!approvefyDirectUploadLiveEnabled()) return false;
      for (var fk in fileDataMap) {
        if (!Object.prototype.hasOwnProperty.call(fileDataMap, fk)) continue;
        var list = approvefyReadFileListValue(fk);
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || typeof item !== 'object') continue;
          var st = item._uploadState;
          if (st === 'uploading' || st === 'verifying' || st === 'error') return true;
          if (!item.intentId && !item.data) return true;
        }
      }
      return false;
    }

    function approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing) {
      var maxMb = Math.round(maxFileSizeBytes / (1024 * 1024));
      var existingCount = Array.isArray(existing) ? existing.length : existing ? 1 : 0;
      if (existingCount + fileList.length > maxCount) {
        if (errorDiv) {
          var countErrorMsg = t('fileCountError');
          if (!countErrorMsg || countErrorMsg === 'fileCountError') {
            countErrorMsg = 'You can upload a maximum of {max} file(s).';
          }
          if (countErrorMsg.indexOf('{max}') === -1) countErrorMsg = 'You can upload a maximum of {max} file(s).';
          errorDiv.textContent = countErrorMsg.replace('{max}', String(maxCount));
          errorDiv.style.display = 'block';
        }
        return null;
      }
      var valid = [];
      for (var fi = 0; fi < fileList.length; fi++) {
        var file = fileList[fi];
        var ext = '.' + file.name.split('.').pop().toLowerCase();
        if (ALLOWED_EXT.indexOf(ext) === -1 && ALLOWED_TYPES.indexOf(file.type) === -1) {
          var typeErr = t('fileTypeError');
          if (errorDiv) {
            errorDiv.textContent =
              typeErr && typeErr !== 'fileTypeError' ? typeErr : 'Only JPG, PNG, and PDF files are allowed.';
            errorDiv.style.display = 'block';
          }
          return null;
        }
        if (file.size > maxFileSizeBytes) {
          if (errorDiv) {
            var sizeErrorMsg = t('fileSizeError');
            if (!sizeErrorMsg || sizeErrorMsg === 'fileSizeError') sizeErrorMsg = 'File size must be under {max} MB.';
            if (sizeErrorMsg.indexOf('{max}') === -1) sizeErrorMsg = 'File size must be under {max} MB.';
            errorDiv.textContent = sizeErrorMsg.replace('{max}', String(maxMb));
            errorDiv.style.display = 'block';
          }
          return null;
        }
        valid.push(file);
      }
      return valid;
    }

    function handleFileSelectMetadataOnly(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      if (errorDiv) {
        errorDiv.style.display = 'none';
        errorDiv.textContent = '';
      }
      var fileList = files && files.length ? (Array.isArray(files) ? files : [files]) : [];
      if (!fileList.length) return;
      var existing = fileDataMap[fieldName];
      var valid = approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing);
      if (!valid || !valid.length) return;
      var existingArr = approvefyReadFileListValue(fieldName);
      var entries = valid.map(function (f) {
        return { name: f.name, type: f.type, size: f.size, _uploadState: 'complete' };
      });
      approvefyMergeFileDataMap(fieldName, existingArr.concat(entries), maxCount);
      var input = zone.querySelector('input[type="file"]');
      if (input) input.value = '';
      renderFileList(zone, fieldName);
    }

    function initFileUploadZones() {
      var zones = form.querySelectorAll('.custom-file-upload-zone');
      zones.forEach(function(zone) {
        if (zone.getAttribute('data-approvefy-fz-bound') === '1') return;
        zone.setAttribute('data-approvefy-fz-bound', '1');
        var input = zone.querySelector('input[type="file"]');
        var fieldName = zone.getAttribute('data-field-name');
        var maxCount = parseInt(zone.getAttribute('data-max-file-count'), 10) || 1;
        var maxFileSizeMb = parseInt(zone.getAttribute('data-max-file-size-mb'), 10) || 5;
        var maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
        var errorDiv = document.getElementById(zone.id + '-error');

        zone.addEventListener('click', function(e) {
          if (e.target === input) return;
          input.click();
        });

        zone.addEventListener('dragover', function(e) {
          e.preventDefault();
          zone.classList.add('dragover');
        });

        zone.addEventListener('dragleave', function() {
          zone.classList.remove('dragover');
        });

        zone.addEventListener('drop', function(e) {
          e.preventDefault();
          zone.classList.remove('dragover');
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFileSelect(Array.prototype.slice.call(e.dataTransfer.files), zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });

        input.addEventListener('change', function() {
          if (input.files && input.files.length > 0) {
            var selected = Array.prototype.slice.call(input.files);
            handleFileSelect(selected, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          }
        });
      });
    }

    function handleFileSelect(files, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes) {
      if (errorDiv) { errorDiv.style.display = 'none'; errorDiv.textContent = ''; }
      if (!files || files.length === 0) return;
      maxCount = maxCount || 1;
      maxFileSizeBytes = maxFileSizeBytes || (5 * 1024 * 1024);
      var fileList = files.length ? (Array.isArray(files) ? files : Array.prototype.slice.call(files)) : [];
      var existing = fileDataMap[fieldName];
      var validFiles = approvefyValidateSelectedFiles(fileList, errorDiv, maxCount, maxFileSizeBytes, existing);
      if (!validFiles || !validFiles.length) {
        var resetInput = zone.querySelector('input[type="file"]');
        if (resetInput) resetInput.value = '';
        return;
      }
      if (approvefyDirectUploadLiveEnabled()) {
        approvefyLoadDirectUploadModule()
          .then(function (impl) {
            impl.handleFileSelectDirect(validFiles, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
          })
          .catch(function () {
            var loadFail = t('uploadVerifyFailed') || 'Upload verification failed.';
            if (errorDiv) {
              errorDiv.textContent = loadFail;
              errorDiv.style.display = 'block';
            }
          });
        return;
      }
      if (config && config.directUpload === true && approvefyIsMetadataOnlyFileSimulation()) {
        handleFileSelectMetadataOnly(validFiles, zone, fieldName, errorDiv, maxCount, maxFileSizeBytes);
        return;
      }
      var results = [];
      var pending = validFiles.length;
      var progressWrap = zone.querySelector('.custom-file-upload-progress');
      var progressBar = zone.querySelector('.custom-file-upload-progress-bar');
      var progressText = zone.querySelector('.custom-file-upload-progress-text');
      var totalBytes = 0;
      validFiles.forEach(function(f) { totalBytes += f.size; });
      var loadedByIndex = {};
      function updateProgress() {
        if (!progressBar || !progressText) return;
        var loaded = 0;
        for (var k in loadedByIndex) loaded += loadedByIndex[k];
        var pct = totalBytes ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0;
        progressBar.style.width = pct + '%';
        var label = t('uploadProgress') || 'Uploading';
        progressText.textContent = label + ' ' + pct + '%';
      }
      if (progressWrap && progressBar && progressText) {
        progressWrap.style.display = 'block';
        progressBar.style.width = '0%';
        var startLabel = t('uploadProgress') || 'Uploading';
        progressText.textContent = startLabel + ' 0%';
      }
      validFiles.forEach(function(file, idx) {
        var reader = new FileReader();
        reader.onprogress = function(e) {
          loadedByIndex[idx] = (e && e.lengthComputable && e.loaded != null) ? e.loaded : file.size;
          updateProgress();
        };
        reader.onload = function() {
          loadedByIndex[idx] = file.size;
          updateProgress();
          results.push({ name: file.name, type: file.type, size: file.size, data: reader.result });
          pending--;
          if (pending === 0) {
            if (progressWrap && progressBar && progressText) {
              progressWrap.style.display = 'none';
              progressBar.style.width = '0%';
            }
            var existingArr = approvefyReadFileListValue(fieldName);
            approvefyMergeFileDataMap(fieldName, existingArr.concat(results), maxCount);
            renderFileList(zone, fieldName);
          }
        };
        reader.readAsDataURL(file);
      });
    }

    function renderFileList(zone, fieldName) {
      var list = zone.querySelector('.custom-file-upload-list');
      var textEl = zone.querySelector('.custom-file-upload-text');
      var hintEl = zone.querySelector('.custom-file-upload-hint');
      if (!list) return;
      list.innerHTML = '';
      var files = approvefyReadFileListValue(fieldName);
      if (!files.length) {
        zone.classList.remove('has-file');
        var emptyLabel = t('selectFile') || t('uploadClickOrDrag');
        if (textEl) textEl.textContent = emptyLabel;
        if (hintEl) { var mb = zone.getAttribute('data-max-file-size-mb') || '5'; var h = t('uploadHintMax'); hintEl.textContent = (h && h !== 'uploadHintMax') ? h.replace('{max}', mb) : 'JPG, PNG, PDF \u2014 Max ' + mb + ' MB'; }
        return;
      }
      files.forEach(function(file, idx) {
        var row = document.createElement('div');
        row.className = 'custom-file-item';
        var nameSpan = document.createElement('span');
        nameSpan.className = 'custom-file-item-name';
        var statusSuffix = '';
        if (file._uploadState === 'uploading') {
          statusSuffix = ' (' + (t('uploadProgress') || 'Uploading') + ' ' + (file._uploadPct || 0) + '%)';
        } else if (file._uploadState === 'verifying') {
          statusSuffix = ' (' + (t('uploadVerifying') || 'Verifying upload…') + ')';
        } else if (file._uploadState === 'error') {
          statusSuffix = ' (' + (t('uploadVerifyFailed') || 'Upload verification failed.') + ')';
        } else if (file._uploadState === 'complete' || file.intentId) {
          statusSuffix = ' (' + (t('uploadComplete') || 'Upload complete') + ')';
        }
        nameSpan.title = file.name;
        nameSpan.textContent = file.name + statusSuffix;
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'custom-file-item-remove';
        var removeLabel = t('uploadRemove') || 'Remove';
        removeBtn.setAttribute('aria-label', removeLabel);
        removeBtn.textContent = '\u00d7';
        removeBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          if (file._xhr && typeof file._xhr.abort === 'function') {
            try { file._xhr.abort(); } catch (eAbort) { void eAbort; }
          }
          var cancelId = file.intentId || file._pendingIntentId;
          if (cancelId && approvefyDirectUploadLiveEnabled()) {
            void approvefyLoadDirectUploadModule().then(function (impl) {
              return impl.cancelIntent(cancelId);
            });
          }
          var arr = approvefyReadFileListValue(fieldName);
          arr.splice(idx, 1);
          approvefyMergeFileDataMap(fieldName, arr, parseInt(zone.getAttribute('data-max-file-count'), 10) || 1);
          var input = zone.querySelector('input[type="file"]');
          if (input) input.value = '';
          renderFileList(zone, fieldName);
        });
        row.appendChild(nameSpan);
        row.appendChild(removeBtn);
        if (file._uploadState === 'error' && file._sourceFile) {
          var retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'custom-file-item-retry';
          retryBtn.textContent = t('uploadRetry') || 'Retry';
          retryBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            var source = file._sourceFile;
            file._uploadState = 'uploading';
            file._uploadPct = 0;
            renderFileList(zone, fieldName);
            approvefyLoadDirectUploadModule()
              .then(function (impl) {
                return impl.uploadSingleFile(source, fieldName, zone, file, function () {
                  renderFileList(zone, fieldName);
                });
              })
              .catch(function () {
                var errDiv = document.getElementById(zone.id + '-error');
                var failMsg = t('uploadVerifyFailed') || 'Upload verification failed.';
                if (errDiv) {
                  errDiv.textContent = failMsg;
                  errDiv.style.display = 'block';
                }
              });
          });
          row.appendChild(retryBtn);
        }
        list.appendChild(row);
      });
      zone.classList.add('has-file');
      if (files.length === 1) {
        if (textEl) textEl.textContent = files[0].name;
        if (hintEl) hintEl.textContent = (files[0].size / 1024).toFixed(1) + ' KB';
      } else {
        if (textEl) textEl.textContent = files.length + ' ' + (t('filesSelected') || 'files selected');
        if (hintEl) hintEl.textContent = '';
      }
    }

    /**
     * Single anchored-panel controller for phone / country / select dropdowns.
     * Prefers native non-modal Popover (top layer); falls back to a fixed portal
     * or inline expand when viewport space is insufficient. Never force-scrolls.
     */
