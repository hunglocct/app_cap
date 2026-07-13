// DOM Elements
const configToggleBtn = document.getElementById('config-toggle-btn');
const configModal = document.getElementById('config-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const saveWebConfigBtn = document.getElementById('save-web-config');
const refreshBtn = document.getElementById('refresh-btn');
const searchInput = document.getElementById('search-input');
const statsCounter = document.getElementById('stats-counter');
const emptyState = document.getElementById('gallery-empty-state');
const emptyTitle = document.getElementById('empty-title');
const emptyDesc = document.getElementById('empty-desc');
const loadingSkeleton = document.getElementById('gallery-loading');
const galleryGrid = document.getElementById('gallery-grid');
const uploadFolderBtn = document.getElementById('upload-folder-btn');
const folderInput = document.getElementById('folder-input');
const userSelect = document.getElementById('user-select');

// Restore user select from cache
const cachedUser = localStorage.getItem('web-selected-user') || 'user1';
userSelect.value = cachedUser;
userSelect.addEventListener('change', (e) => {
  localStorage.setItem('web-selected-user', e.target.value);
  syncGallery();
});

// Inputs
const webSupabaseUrl = document.getElementById('web-supabase-url');
const webSupabaseKey = document.getElementById('web-supabase-key');
const webSupabaseBucket = document.getElementById('web-supabase-bucket');

// Lightbox Elements
const lightbox = document.getElementById('lightbox');
const closeLightboxBtn = document.getElementById('close-lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxFilename = document.getElementById('lightbox-filename');
const lightboxMeta = document.getElementById('lightbox-meta');
const lightboxCopy = document.getElementById('lightbox-copy');
const lightboxDownload = document.getElementById('lightbox-download');

// Toast
const toast = document.getElementById('toast');

let supabaseClient = null;
let screenshots = [];

// Event Listeners
configToggleBtn.addEventListener('click', () => configModal.classList.add('open'));
closeModalBtn.addEventListener('click', () => configModal.classList.remove('open'));
configModal.addEventListener('click', (e) => {
  if (e.target === configModal) configModal.classList.remove('open');
});

uploadFolderBtn.addEventListener('click', () => {
  if (!supabaseClient) {
    showToast('Please configure settings first.', true);
    return;
  }
  folderInput.click();
});

folderInput.addEventListener('change', async (e) => {
  const files = e.target.files;
  if (!files || files.length === 0) return;

  const bucket = localStorage.getItem('web-supabase-bucket') || 'screenshots';
  const selectedUser = userSelect.value;
  showToast(`Uploading folder: ${files.length} file(s)...`);

  let successCount = 0;
  let errorCount = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const relativePath = file.webkitRelativePath || file.name;
    const storagePath = `hack/${selectedUser}/${relativePath}`;

    try {
      const { error } = await supabaseClient.storage
        .from(bucket)
        .upload(storagePath, file, {
          upsert: true,
          contentType: file.type || 'application/octet-stream'
        });

      if (error) throw error;
      successCount++;
    } catch (err) {
      console.error(`Failed to upload ${relativePath}:`, err);
      errorCount++;
    }
  }

  // Insert folder metadata into Supabase CSDL table
  if (successCount > 0) {
    const firstRelativePath = files[0].webkitRelativePath || files[0].name;
    const folderName = firstRelativePath.split('/')[0];
    const folderPath = `hack/${selectedUser}/${folderName}`;
    try {
      const { error: dbError } = await supabaseClient
        .from('folders')
        .upsert([
          {
            name: folderName,
            user_tag: selectedUser,
            path: folderPath
          }
        ], { onConflict: 'path' });

      if (dbError) throw dbError;
    } catch (dbErr) {
      console.error("Database insert failed:", dbErr);
    }
  }

  folderInput.value = '';

  if (errorCount === 0) {
    showToast(`Uploaded ${successCount} files successfully!`);
  } else {
    showToast(`Uploaded ${successCount} files, ${errorCount} failed.`, true);
  }

  syncGallery();
});

saveWebConfigBtn.addEventListener('click', () => {
  const url = webSupabaseUrl.value.trim();
  const key = webSupabaseKey.value.trim();
  const bucket = webSupabaseBucket.value.trim() || 'screenshots';

  if (!url || !key) {
    showToast('Please enter both URL and Anon Key', true);
    return;
  }

  localStorage.setItem('web-supabase-url', url);
  localStorage.setItem('web-supabase-key', key);
  localStorage.setItem('web-supabase-bucket', bucket);

  configModal.classList.remove('open');
  initSupabase(url, key);
  syncGallery();
});

refreshBtn.addEventListener('click', () => {
  syncGallery();
});

searchInput.addEventListener('input', (e) => {
  filterGallery(e.target.value.trim());
});

// Init on load
window.addEventListener('DOMContentLoaded', () => {
  loadConfig();
});

function loadConfig() {
  const url = localStorage.getItem('web-supabase-url') || 'https://mlxnyzshilhhllhzmefq.supabase.co';
  const key = localStorage.getItem('web-supabase-key') || 'sb_publishable_5zKcESvLVsiIbyzEIWgRwA_898iL3nZ';
  const bucket = localStorage.getItem('web-supabase-bucket') || 'screenshots';

  webSupabaseUrl.value = url;
  webSupabaseKey.value = key;
  webSupabaseBucket.value = bucket;

  if (url && key) {
    initSupabase(url, key);
    syncGallery();
  } else {
    showEmptyState('Connection Required', 'Configure your Supabase connection parameters by clicking the Settings button above.');
  }
}

function initSupabase(url, key) {
  if (typeof supabase !== 'undefined') {
    try {
      supabaseClient = supabase.createClient(url, key);
    } catch (e) {
      console.error(e);
      showEmptyState('Connection Error', 'Could not initialize Supabase. Check your URL and Key settings.');
    }
  } else {
    showEmptyState('Library Missing', 'Supabase CDN client script failed to load.');
  }
}

function showEmptyState(title, desc) {
  emptyTitle.textContent = title;
  emptyDesc.textContent = desc;
  emptyState.style.display = 'flex';
  galleryGrid.style.display = 'none';
  loadingSkeleton.style.display = 'none';
  statsCounter.textContent = '0 Screenshots';
}

// Fetch screenshots from storage
async function syncGallery() {
  if (!supabaseClient) {
    showEmptyState('Connection Required', 'Please configure settings first.');
    return;
  }

  const bucket = localStorage.getItem('web-supabase-bucket') || 'screenshots';
  const selectedUser = userSelect.value;
  
  // Update state to Loading
  emptyState.style.display = 'none';
  galleryGrid.style.display = 'none';
  loadingSkeleton.style.display = 'grid';
  statsCounter.textContent = 'Syncing...';

  try {
    const { data, error } = await supabaseClient.storage.from(bucket).list(selectedUser, {
      limit: 100,
      sortBy: { column: 'name', order: 'desc' }
    });

    if (error) throw error;

    // Filter image files only (e.g. filename matches screenshot_* or extensions)
    const files = data.filter(file => {
      const ext = file.name.split('.').pop().toLowerCase();
      return ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
    });

    screenshots = files.map(file => {
      const storagePath = `${selectedUser}/${file.name}`;
      const { data: publicUrlData } = supabaseClient.storage.from(bucket).getPublicUrl(storagePath);
      return {
        name: file.name,
        storagePath: storagePath,
        url: publicUrlData.publicUrl,
        created_at: file.created_at,
        metadata: file.metadata || {}
      };
    });

    loadingSkeleton.style.display = 'none';
    
    if (screenshots.length === 0) {
      showEmptyState('No Screenshots Found', `No images were found in the '${bucket}' bucket. Try capturing some with your desktop app!`);
    } else {
      galleryGrid.style.display = 'grid';
      renderGrid(screenshots);
    }
  } catch (error) {
    console.error('Fetch error:', error);
    loadingSkeleton.style.display = 'none';
    showEmptyState('Sync Failed', `Error fetching files from bucket: ${error.message || error}`);
    showToast('Failed to sync: ' + (error.message || error), true);
  }
}

function renderGrid(items) {
  galleryGrid.innerHTML = '';
  statsCounter.textContent = `${items.length} Screenshot${items.length === 1 ? '' : 's'}`;

  items.forEach(item => {
    const card = document.createElement('div');
    card.className = 'gallery-card';
    
    // Parse date
    const dateObj = new Date(item.created_at);
    const dateFormatted = dateObj.toLocaleDateString() + ' ' + dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    // Size check
    const sizeKB = item.metadata.size ? Math.round(item.metadata.size / 1024) + ' KB' : 'Unknown size';

    card.innerHTML = `
      <div class="card-img-wrapper" onclick="openLightbox('${item.url}', '${item.name}', '${dateFormatted} | ${sizeKB}')">
        <img src="${item.url}" class="card-img" alt="Screenshot" loading="lazy">
      </div>
      <div class="card-body">
        <div class="card-title" title="${item.name}">${item.name}</div>
        <div class="card-meta">
          <span>${dateFormatted}</span>
          <span>${sizeKB}</span>
        </div>
        <div class="card-actions">
          <button class="card-btn" onclick="copyLink('${item.url}')" title="Copy public URL">
            <svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
            Copy
          </button>
          <a href="${item.url}" download="${item.name}" target="_blank" class="card-btn" style="text-decoration: none;" title="Open and download">
            <svg viewBox="0 0 24 24"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z"/></svg>
            Download
          </a>
          <button class="card-btn delete-card-btn" onclick="deleteItem('${item.name}', '${item.storagePath}')" title="Delete forever">
            <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
            Delete
          </button>
        </div>
      </div>
    `;
    galleryGrid.appendChild(card);
  });
}

function filterGallery(query) {
  const q = query.toLowerCase();
  const filtered = screenshots.filter(item => item.name.toLowerCase().includes(q));
  renderGrid(filtered);
}

// Actions
function copyLink(url) {
  navigator.clipboard.writeText(url).then(() => {
    showToast('Link copied to clipboard!');
  }).catch(err => {
    console.error('Could not copy:', err);
    showToast('Failed to copy', true);
  });
}

async function deleteItem(name, storagePath) {
  if (!confirm(`Are you sure you want to delete ${name}? This action cannot be undone.`)) return;

  const bucket = localStorage.getItem('web-supabase-bucket') || 'screenshots';
  try {
    const { error } = await supabaseClient.storage.from(bucket).remove([storagePath]);
    if (error) throw error;
    
    showToast('Screenshot deleted successfully!');
    syncGallery();
  } catch (error) {
    console.error(error);
    showToast('Delete failed: ' + (error.message || error), true);
  }
}

// Lightbox Controls
function openLightbox(url, name, meta) {
  lightboxImg.src = url;
  lightboxFilename.textContent = name;
  lightboxMeta.textContent = meta;
  lightboxDownload.href = url;
  lightboxDownload.setAttribute('download', name);
  
  // Set copy action inside lightbox
  lightboxCopy.onclick = () => copyLink(url);
  
  lightbox.classList.add('open');
}

closeLightboxBtn.addEventListener('click', () => lightbox.classList.remove('open'));
lightbox.addEventListener('click', (e) => {
  if (e.target === lightbox || e.target === lightbox.querySelector('.lightbox-content-wrapper')) {
    lightbox.classList.remove('open');
  }
});

// Toast controller
function showToast(message, isError = false) {
  toast.textContent = message;
  toast.style.background = isError ? 'var(--accent-rose)' : 'var(--accent-emerald)';
  toast.style.boxShadow = isError ? '0 10px 25px rgba(244, 63, 94, 0.3)' : '0 10px 25px rgba(16, 185, 129, 0.3)';
  toast.classList.add('show');
  
  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// Drag and Drop folder saving feature
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation();

  // If in Electron, send to main process
  const paths = [];
  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    for (let i = 0; i < e.dataTransfer.files.length; i++) {
      const file = e.dataTransfer.files[i];
      if (file.path) {
        paths.push(file.path);
      }
    }
  }

  if (window.electronAPI && window.electronAPI.saveDroppedPaths && paths.length > 0) {
    window.electronAPI.saveDroppedPaths(paths);
    return;
  }

  // Fallback for standard browsers
  if (e.dataTransfer.items) {
    for (let i = 0; i < e.dataTransfer.items.length; i++) {
      const item = e.dataTransfer.items[i].webkitGetAsEntry();
      if (item) {
        traverseFileTree(item);
      }
    }
  }
});

async function traverseFileTree(item, path = '') {
  if (item.isFile) {
    item.file((file) => {
      const reader = new FileReader();
      reader.onload = function(e) {
        const content = e.target.result;
        const blob = new Blob([content], { type: file.type || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `hack/${path}${file.name}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
      reader.readAsArrayBuffer(file);
    });
  } else if (item.isDirectory) {
    const dirReader = item.createReader();
    const readAllEntries = () => {
      dirReader.readEntries((entries) => {
        if (entries.length > 0) {
          for (let i = 0; i < entries.length; i++) {
            traverseFileTree(entries[i], path + item.name + '/');
          }
          readAllEntries();
        }
      });
    };
    readAllEntries();
  }
}
