// QA fix 3: OMS, Stat Lab, bond/greeks calculators, F&O heatmap/strategy, portfolio,
// optimizer, algorithm framework, position sizer, ops dashboard, blends, saved views, login.
const dict: Record<string, string> = {
  // OMS / compliance
  "Restriction lifted for {symbol}": "已解除 {symbol} 的限制",
  "Enter a symbol": "请输入代码",
  "Enter a quantity": "请输入数量",
  "Quantity must be greater than 0": "数量必须大于 0",
  "Restricted Symbols": "受限代码",
  "No symbols are restricted.": "当前没有受限代码。",
  "The restricted list is unavailable right now.": "受限列表暂时无法读取。",
  "Lift restriction": "解除限制",
  "No audit events yet.": "暂无审计事件。",

  // Stat Lab
  "Horizon must be a whole number between 1 and 120": "预测期必须是 1 到 120 之间的整数",

  // Bond / option greeks calculators
  "Coupon rate must be 0 or greater": "票面利率必须大于或等于 0",
  "Face value must be greater than 0": "面值必须大于 0",
  "Years to maturity must be greater than 0": "剩余期限（年）必须大于 0",
  "Frequency must be a whole number from 1 to 12": "付息频率必须是 1 到 12 之间的整数",
  "Enter a valid yield to maturity": "请输入有效的到期收益率",
  "Market price must be greater than 0": "市场价格必须大于 0",
  "Spot price must be greater than 0": "现价必须大于 0",
  "Strike price must be greater than 0": "行权价必须大于 0",
  "Time to expiry must be greater than 0": "到期时间必须大于 0",
  "Enter a valid risk-free rate": "请输入有效的无风险利率",
  "Volatility must be greater than 0": "波动率必须大于 0",
  "Enter a valid dividend yield": "请输入有效的股息率",

  // F&O heatmap
  "Loading heatmap data… The first load after a quiet period can take up to 20 seconds.":
    "正在加载热力图数据…闲置一段时间后的首次加载可能需要约 20 秒。",
  "Still loading {count} of {total} symbols. Tiles fill in automatically.":
    "仍在加载 {total} 个代码中的 {count} 个，色块会自动补全。",

  // F&O strategy
  "Building {preset} timed out. The option chain may still be loading; try again shortly.":
    "构建 {preset} 超时。期权链可能仍在加载，请稍后重试。",
  "Could not build {preset}: {error}": "无法构建 {preset}：{error}",
  "Building {preset}…": "正在构建 {preset}…",

  // Portfolio
  "Quick pick": "快速选择",
  "{count} holding(s) have no live price and are left out of value and P&L.":
    "{count} 个持仓没有实时价格，未计入市值和盈亏。",

  // Portfolio optimizer options
  "Enter at least 2 tickers": "请至少输入 2 个代码",
  "Min weight must be a number no larger than max weight": "最小权重必须是不大于最大权重的数字",
  "Minimum Risk": "最小风险",
  "Maximum Sharpe": "最大夏普比率",
  "Maximum Return": "最大收益",
  "Maximum Utility": "最大效用",
  Variance: "方差",
  "Mean Absolute Deviation": "平均绝对偏差",
  "Conditional VaR": "条件风险价值（CVaR）",
  "Conditional Drawdown at Risk": "条件回撤风险（CDaR）",
  "Mean-Risk (Classic)": "均值-风险（经典）",
  "Hierarchical Risk Parity": "分层风险平价",
  "Hierarchical Equal Risk Contribution": "分层等风险贡献",
  "Black-Litterman": "Black-Litterman",
  "Risk Parity (ERC)": "风险平价（等风险贡献）",
  "Nested Clustered Optimization": "嵌套聚类优化",
  Sample: "样本",
  "Ledoit-Wolf Shrinkage": "Ledoit-Wolf 收缩",
  EWMA: "EWMA",
  "Gerber Statistic": "Gerber 统计量",

  // Algorithm framework
  "Enter at least 1 ticker": "请至少输入 1 个代码",
  "Choose an alpha model and a portfolio construction model": "请选择一个 Alpha 模型和一个组合构建模型",
  "Initial cash must be greater than 0": "初始资金必须大于 0",

  // Position sizer
  "No position: {reason}": "无仓位：{reason}",

  // Portfolio Lab blends
  "Failed to delete blend": "删除组合失败",
  'Delete blend "{name}"?': "删除组合“{name}”？",
  "Enter a blend name": "请输入组合名称",
  "Add at least one strategy": "请至少添加一个策略",
  "At least one strategy needs a weight above 0": "至少一个策略的权重需大于 0",

  // Ops dashboard
  "Engage the circuit breaker? Every new OMS order will be rejected until it is released.":
    "启用熔断？在解除前，所有新的 OMS 订单都将被拒绝。",
  "Release the circuit breaker and accept new OMS orders again?": "解除熔断并重新接受新的 OMS 订单？",
  "Circuit breaker engaged: new orders are halted.": "熔断已启用：新订单已暂停。",
  "Circuit breaker released.": "熔断已解除。",
  "Not available: no broker position feed is connected to flatten.": "不可用：未连接可平仓的券商持仓数据。",
  "Not available: the OMS has no order-cancel endpoint yet.": "不可用：OMS 暂无撤单接口。",
  "To stop new orders now, use the circuit breaker on the RISK tab.": "如需立即停止新订单，请使用“风控”标签页中的熔断。",
  "No execution feed is connected.": "未连接成交数据流。",
  "Not available: model deployment is not connected.": "不可用：未连接模型部署。",
  "Opens the backtesting workspace.": "打开回测工作区。",
  "No live factor health feed is connected.": "未连接实时因子健康数据。",
  "Opens the portfolio optimizer to compute target weights.": "打开组合优化器计算目标权重。",
  "Opens scheduled reports.": "打开定时报告。",
  "Sector concentration is shown on the Risk dashboard.": "行业集中度显示在风险仪表盘中。",
  "Open Risk dashboard": "打开风险仪表盘",
  "Order circuit breaker": "订单熔断",
  "ENGAGED: new OMS orders are rejected": "已启用：新的 OMS 订单将被拒绝",
  RELEASED: "已解除",
  "Position and ADV limits are enforced by the OMS server policy on every order.":
    "每笔订单都会按 OMS 服务端策略检查持仓和日均成交量限制。",
  "RELEASE CIRCUIT BREAKER": "解除熔断",
  "Opens Risk; run it from the STRESS TEST tab.": "打开风险页面，请在“压力测试”标签页中运行。",

  // Saved views
  "All saved views": "全部已保存视图",
  "Could not load saved views.": "无法加载已保存视图。",
  "Rename failed": "重命名失败",
  cockpit: "驾驶舱",
  workspace: "工作区",
  backtesting: "回测",

  // Login
  "ACCESS TERMINAL": "进入终端",

  // Model Lab compare
  "Comparing runs…": "正在比较运行…",
  "Compare failed: {error}": "比较失败：{error}",
};

export default dict;
