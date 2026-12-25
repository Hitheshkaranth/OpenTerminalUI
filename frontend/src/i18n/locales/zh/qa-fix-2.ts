/**
 * zh-CN strings added by QA fix batch 2: mutual fund search, crypto derivatives,
 * plugins, paper trading statuses, stock detail, tear-sheets, Model Lab robustness
 * output, journal, model governance, watchlists, news and research autopilot.
 */
const dict: Record<string, string> = {
  // Mutual funds
  "Fund search failed. Try again.": "基金搜索失败，请重试。",
  "No funds found.": "未找到基金。",

  // Crypto derivatives
  "Estimated from spot market data, not exchange-reported funding, open interest or liquidations.":
    "基于现货市场数据估算，并非交易所公布的资金费率、未平仓合约或爆仓数据。",

  // Plugins
  "Failed to update plugin": "插件更新失败",
  "Failed to reload plugin": "插件重新加载失败",

  // Paper trading order statuses
  "Pending (order status)": "待成交",
  "Filled (order status)": "已成交",
  "Rejected (order status)": "已拒绝",
  "Cancelled (order status)": "已撤销",
  "Partially filled (order status)": "部分成交",
  "Expired (order status)": "已过期",

  // Stock detail
  "No data found for {symbol}. Check the symbol and try again.": "未找到 {symbol} 的数据，请检查代码后重试。",

  // Tear-sheets
  "Loading tear-sheet…": "正在加载报告…",
  "Could not load the tear-sheet: {error}": "无法加载报告：{error}",
  "Request failed.": "请求失败。",

  // Model Lab runs and robustness output
  Queued: "排队中",
  Succeeded: "已完成",
  "Avg in-sample Sharpe": "样本内平均夏普",
  "Avg out-of-sample Sharpe": "样本外平均夏普",
  Degradation: "衰减",
  Fold: "折",
  "In-sample Sharpe": "样本内夏普",
  "Out-of-sample Sharpe": "样本外夏普",
  "In-sample return": "样本内收益",
  "Out-of-sample return": "样本外收益",
  "Not enough history to build walk-forward folds.": "历史数据不足，无法构建滚动前推折。",
  Combinations: "组合数",
  "Walk-forward failed: {error}": "滚动前推失败：{error}",

  // Trade journal
  "Exit date must be on or after the entry date.": "平仓日期不能早于开仓日期。",
  "Could not save the trade.": "无法保存该交易。",

  // Model governance
  "Enter a run ID first.": "请先输入运行 ID。",
  "Enter one or more run IDs to compare.": "请输入一个或多个要比较的运行 ID。",
  "No matching runs found.": "未找到匹配的运行。",
  "Model run not found": "未找到模型运行",

  // Watchlists
  "The watchlist could not be created.": "无法创建自选列表。",
  "Enter a name for the watchlist.": "请输入自选列表名称。",
  "The watchlist could not be deleted.": "无法删除自选列表。",
  "The symbol could not be added.": "无法添加该代码。",
  "Symbol search failed. Try again.": "代码搜索失败，请重试。",
  "No symbol found for {symbol}.": "未找到代码 {symbol}。",
  "Delete watchlist {name}?": "确定删除自选列表 {name}？",

  // News
  "By ticker": "按代码",

  // Research autopilot factor categories and hypotheses
  "Volume-price": "量价",
  Reversal: "反转",
  Intraday: "日内",
  "Mean reversion": "均值回归",
  Liquidity: "流动性",
  Lottery: "彩票效应",
  "Delete hypothesis {statement}": "删除假设：{statement}",
  "Delete hypothesis": "删除假设",
  "Delete this saved hypothesis and its runs?": "确定删除此已保存的假设及其运行记录？",
};

export default dict;
