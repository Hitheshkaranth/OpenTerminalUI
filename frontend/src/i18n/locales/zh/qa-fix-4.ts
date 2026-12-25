// QA fixer 4: strings added while fixing backtesting, screener, command palette/GO bar,
// heatmap, correlation, bonds, risk, sector rotation, yield curve, cockpit and F&O findings.
const dict: Record<string, string> = {
  "When no real prices exist for this ticker, run on a simulated price series. The result is marked SIMULATED.":
    "当该代码没有真实价格数据时，使用模拟价格序列运行。结果将标记为“模拟”。",
  "Use simulated prices if real data is unavailable": "无真实数据时使用模拟价格",
  "SIMULATED: no real price data was available, so this run used simulated prices. Its results say nothing about the real instrument.":
    "模拟：没有可用的真实价格数据，本次回测使用了模拟价格，其结果不能反映真实标的。",
  // Backtesting
  "Intraday data is heavy. {interval} bars are only available for the last {days} days; an earlier start date is moved forward. Fetching may take longer.":
    "日内数据量大。{interval} K 线仅提供最近 {days} 天；更早的开始日期会自动后移。获取可能需要更长时间。",

  // Screener
  "No stock in this universe has data for {fields}, so filters on those fields cannot match.":
    "该股票池中没有任何股票具备 {fields} 数据，因此这些字段的筛选条件无法匹配。",

  // Command palette / GO bar
  "NAV@@palette": "导航",
  "Ask AI": "询问 AI",
  "Send this question to the AI assistant": "将此问题发送给 AI 助手",
  AI: "AI",
  'No symbol or command matches "{query}".': "没有与“{query}”匹配的代码或命令。",

  // Heatmap group toggle (the glossary maps both Sector and Industry to 行业)
  "Sector@@heatmapGroup": "板块",
  "Industry@@heatmapGroup": "细分行业",

  // Correlation dendrogram
  "Merge at distance {distance}": "在距离 {distance} 处合并",
  "No merge tree available": "暂无合并树",

  // Risk dashboard / stress test (empty portfolio)
  "No holdings — add positions to see factor attribution.": "暂无持仓——添加持仓后即可查看因子归因。",
  "No holdings — add positions to run a stress test.": "暂无持仓——添加持仓后即可运行压力测试。",

  // Sector rotation
  "No sector rotation data is available for this benchmark right now.": "该基准当前没有可用的板块轮动数据。",

  // Watchlists
  "A watchlist with this name already exists.": "已存在同名的自选列表。",

  // Yield curve compare
  "Pick a date on or before today; there is no yield curve for future dates.": "请选择今天或更早的日期；未来日期没有收益率曲线。",
  "Could not load the yield curve for {date}.": "无法加载 {date} 的收益率曲线。",
  "Binance USD-M futures. Liquidations counted since {time} (24 h max); Binance reports at most one per symbol per second, so totals are a lower bound.":
    "币安 U 本位合约。爆仓自 {time} 起统计（最多 24 小时）；币安每个品种每秒最多推送一笔，因此合计为下限。",
};

export default dict;
