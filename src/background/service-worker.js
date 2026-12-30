/**
 * DarkLens Background Service Worker (Manifest V3)
 *
 * Updates the extension toolbar badge with each tab's dark-pattern count
 * and severity color, and caches the latest report per tab.
 */

const tabReports = new Map();

function badgeColorFor(report) {
  if (!report || report.paused) return '#64748b';
  if (report.summary.tone === 'danger') return '#ef4444';
  if (report.summary.tone === 'warn') return '#f59e0b';
  return '#10b981';
}

function updateBadge(tabId, report) {
  if (tabId === undefined || tabId === null) return;

  if (!report || report.paused) {
    chrome.action.setBadgeText({ tabId, text: report && report.paused ? 'II' : '' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#64748b' });
    return;
  }

  const total = report.summary && report.summary.counts ? report.summary.counts.total : 0;
  const text = total === 0 ? '' : total > 99 ? '99+' : String(total);

  chrome.action.setBadgeText({ tabId, text });
  chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColorFor(report) });
  if (chrome.action.setBadgeTextColor) {
    chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'DARKLENS_REPORT' && sender.tab && sender.tab.id !== undefined) {
    tabReports.set(sender.tab.id, msg.report);
    updateBadge(sender.tab.id, msg.report);
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'DARKLENS_GET_CACHED_REPORT') {
    sendResponse({ report: tabReports.get(msg.tabId) || null });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabReports.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    tabReports.delete(tabId);
    chrome.action.setBadgeText({ tabId, text: '' });
  }
});
