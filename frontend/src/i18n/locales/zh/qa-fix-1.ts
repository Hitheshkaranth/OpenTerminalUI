// QA fix batch 1: settings export/alerts/schedules, security report export, chart workstation,
// pair trading, journal, DOM, tax lots, compare and other strings added by the fixes.
const dict: Record<string, string> = {
  // Settings: alerts
  "price@@alert": "价格",
  "technical@@alert": "技术面",
  "fundamental@@alert": "基本面",
  "composite@@alert": "组合条件",
  "above@@alert": "高于",
  "below@@alert": "低于",
  "crosses@@alert": "穿越",
  // Settings: scheduled reports and export
  "Enter a valid email address": "请输入有效的邮箱地址",
  "Failed to delete schedule": "删除计划失败",
  "Email delivery is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD on the server; until then schedules are saved but no email is sent.":
    "邮件发送尚未配置。请在服务器上设置 SMTP_HOST、SMTP_USER 和 SMTP_PASSWORD；在此之前计划会被保存，但不会发送任何邮件。",
  "Last delivery failed: {error}": "上次发送失败：{error}",
  "Export failed: {error}": "导出失败：{error}",
  "tax_lots@@dataset": "税务批次",
  "monthly@@dataset": "每月",
  // Security hub
  "Report export failed: {error}": "报告导出失败：{error}",
  Dismiss: "关闭",
  // Chart workstation
  "Show Controls": "显示控制项",
  "Hide Controls": "隐藏控制项",
  "Autosave persists layout, chart setup, indicators, and link/compare/range settings per workspace tab. Drawings and chart-surface controls stay pane-scoped. Templates, defaults, snapshots, and share links restore with fresh pane scopes.":
    "自动保存会按工作区标签页保存布局、图表设置、指标以及联动/对比/区间设置。绘图和图表面板控制仅作用于各自的窗格。模板、默认设置、快照和分享链接恢复时会使用新的窗格作用域。",
  // Research dossiers
  "(optional)": "（可选）",
  "title@@dossierField": "标题",
  "symbol@@dossierField": "代码",
  "market@@dossierField": "市场",
  "thesis@@dossierField": "投资论点",
  "assumptions@@dossierField": "假设",
  "thesis_conditions@@dossierField": "论点条件",
  "catalysts@@dossierField": "催化剂",
  "invalidation_conditions@@dossierField": "失效条件",
  "evidence@@dossierField": "证据",
  "linked_run_ids@@dossierField": "关联运行",
  "portfolio_id@@dossierField": "投资组合",
  "monitoring_enabled@@dossierField": "监控开关",
  "source_fetch_enabled@@dossierField": "来源抓取开关",
  "materiality_threshold@@dossierField": "重要性阈值",
  "earnings_reviews@@dossierField": "财报复盘",
  // Pair trading
  "Symbol 1 is required": "请填写代码 1",
  "Symbol 2 is required": "请填写代码 2",
  "Enter two different symbols": "请输入两个不同的代码",
  "No price history found for {symbols}": "未找到以下代码的价格历史：{symbols}",
  "Cointegrated (p={p})": "存在协整关系（p={p}）",
  "Not cointegrated (p={p})": "不存在协整关系（p={p}）",
  "Two distinct symbols required": "需要两个不同的代码",
  "At least two symbols required": "至少需要两个代码",
  "Insufficient overlapping data for pair test": "重叠数据不足，无法进行配对检验",
  "Insufficient data for spread calculation": "数据不足，无法计算价差",
  "Insufficient data for signal calculation": "数据不足，无法计算信号",
  "Insufficient data for pair scan": "数据不足，无法进行配对扫描",
  "Pair test failed": "配对检验失败",
  "Spread calculation failed": "价差计算失败",
  "Signal calculation failed": "信号计算失败",
  "Pair scan failed": "配对扫描失败",
  // Backend-composed status sentences rendered through t()
  "At least 3 closed trades are required for a shadow-account behavioral report.": "至少需要 3 笔已平仓交易才能生成影子账户行为报告。",
  "Shadow-account behavioral report generated.": "影子账户行为报告已生成。",
  "Checks use saved observations and ingested filings. Source fetching runs only for dossiers where you explicitly enable it; source coverage is separate from condition evaluation.":
    "检查基于已保存的观测和已导入的公告。仅对你明确启用来源抓取的研究档案执行抓取；来源覆盖与条件评估相互独立。",
  // AI insight unavailable message (structured from the backend)
  "{subject} is unavailable - no AI provider is configured. Add an OpenRouter API key or enable a local model in Settings.":
    "{subject}不可用：未配置任何 AI 服务。请在设置中添加 OpenRouter API 密钥或启用本地模型。",
  "{subject} is unavailable - {tried}. Try again in a moment.": "{subject}不可用：{tried}。请稍后重试。",
  "; ": "；",
  "AI analysis": "AI 分析",
  "AI risk analysis": "AI 风险分析",
  "AI backtest analysis": "AI 回测分析",
  "AI {scope} analysis": "AI {scope}分析",
  "AI briefing for {symbol}": "{symbol} 的 AI 简报",
  "global markets": "全球市场",
  "screen results": "筛选结果",
  "collection": "组合",
  "Local model (LM Studio)": "本地模型（LM Studio）",
  "rate limited@@aiReason": "触发限流",
  "API key rejected@@aiReason": "API 密钥被拒绝",
  "timed out@@aiReason": "请求超时",
  "not reachable@@aiReason": "无法连接",
  "returned no usable answer@@aiReason": "未返回可用结果",
  "request failed@@aiReason": "请求失败",
  // Tax lot manager
  "Buy price": "买入价",
  "Buy date": "买入日期",
  "Sell quantity": "卖出数量",
  "Sell price": "卖出价",
  "Sell date": "卖出日期",
  "Lot method": "批次方法",
  "Quantity must be greater than 0": "数量必须大于 0",
  "Price must be greater than 0": "价格必须大于 0",
  "Date is required": "请选择日期",
  // Depth of market
  "Enter a symbol": "请输入代码",
  "Unknown symbol: {symbol}": "未知代码：{symbol}",
  "No quote was found for this symbol, so no order book is shown. Check the symbol and market, then load it again.":
    "未找到该代码的报价，因此不显示订单簿。请检查代码和市场后重新加载。",
  // Compare
  "Enter a symbol for the left side": "请输入左侧代码",
  "Enter a symbol for the right side": "请输入右侧代码",
  "Symbol not found or has no price data: {symbols}": "未找到代码或无价格数据：{symbols}",
};

export default dict;
