/** Dates & relative times (Chinese). Values that wrap a date/time already formatted in zh-CN. */
const dict: Record<string, string> = {
  // Settings → data providers: {time} is a date-fns zhCN relative time with suffix ("2 分钟前", "不到 1 分钟前").
  "Checked {time}@@relative": "{time}检查",
  // Getting started: {time} is an absolute date-time ("2026/12/25 13:30:00").
  "Checked {time}@@at": "检查于 {time}",
};

export default dict;
