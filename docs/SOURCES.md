# 来源与证据边界

## 自由股票研究

公开股票日线与新闻发现使用 Yahoo Finance 公共接口。股票代码、EQUITY 品种类型、币种与返回时间均须通过校验。日线可能延迟，末根可能未收盘，不能保证实际成交价格。

已收录发行人官网目录的公司会从官网首页、业绩目录或 RSS 动态发现公告链接，再读取正文。目录只存公司身份与官网地址，不存写死的财报数字或股票研究答案。

`kind: filing` 为取得的发行人正文片段；`news` 为取得的媒体正文且未独立交叉核验；`discovery` 仅为发现的标题或链接，不能作为模型硬事实引用。正文为自动截取，重要结论需要打开全文核对口径。

2026-09-08 对 MRVL、AMD、MSFT、AAPL 的公开检索实测，分别取得股票日线及正式业绩公告正文。对应公告日期为 2026-08-27、2026-08-04、2026-07-29、2026-07-30。这是有日期的样本验收，不代表全部股票或未来请求一定可用。

## 可复现历史案例

NVDA 案例使用 NVIDIA 官方投资者关系公告：

- [FY2025 Q4 及全年业绩](https://investor.nvidia.com/news/press-release-details/2025/NVIDIA-Announces-Financial-Results-for-Fourth-Quarter-and-Fiscal-2025/default.aspx)，发布于 2025-02-26。
- [FY2026 Q1 业绩](https://investor.nvidia.com/news/press-release-details/2025/NVIDIA-Announces-Financial-Results-for-First-Quarter-Fiscal-2026/default.aspx)，发布于 2025-05-28。
- [FY2026 Q2 业绩](https://investor.nvidia.com/news/press-release-details/2025/NVIDIA-Announces-Financial-Results-for-Second-Quarter-Fiscal-2026/default.aspx)，发布于 2025-08-27。

初始回放只能使用 2025-05-28 已公开资料；后续更新才引入 08-27 公告。Q1 中的 Q2 指引是当时已知的管理层预期，不是 Q2 实绩。

八条演示输入包含五条公告证据项、两条明确标注的模拟转载和一条模拟传闻。事件 ID 与解释由人工准备；程序按有效来源与事件 ID 归并。不同重要事项不能仅因来自同一公告而合并，多个转载也不增加独立佐证。

三份公告都来自同一发行人，不能写成三个独立机构验证。GAAP、non-GAAP 与剔除 H20 的进一步调整口径保留；百分点差值是算术，不等于全部来自经营改善。中国客户 H20 销售不是整个中国地区营收，境外客户销售不能证明对华恢复。

历史案例未填入未经核验的同期价格，且不参与自由研究结果的静默回填。模拟噪声与固定案例用于展示交互，不证明通用语义降噪效果。
