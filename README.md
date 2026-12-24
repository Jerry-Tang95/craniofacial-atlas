# 颌面图谱

[在线打开颌面图谱](https://jerry-tang95.github.io/craniofacial-atlas/)

这是一个中文颌面解剖与手术教学网页。拖动头颅可旋转视角，滚轮可缩放。通过分层、拆解和神经透视观察骨骼、牙列及神经走行。

- **手术演示**覆盖下颌角、颧骨颧弓、正颌和颏成形术。可逐步查看骨段移动、术前轮廓及固定示意。
- **外观模拟**使用三维参考头部对比术前术后，支持双向调整和局部擦除。
- **三视图模拟**在浏览器中处理本地照片，支持正面及左右侧面轮廓调整和对比图导出。可用[女性三视图样本](女性三视图.png)体验。

模型和测量值用于教学示意。个人手术方案及预期效果需要结合临床检查和影像评估。

## 离线使用与开发

下载 [颌面图谱.html](颌面图谱.html) 后，用支持 WebGL 2 的浏览器打开。源码位于 [制作文件](制作文件)，构建和验证流程见 [AGENTS.md](AGENTS.md)。

GitHub Pages 发布根目录的网页。更新该文件并推送至 `main` 后，GitHub Actions 自动部署。

## 模型来源

BodyParts3D, © The Database Center for Life Science, licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

原始数据、模型处理和第三方授权详见[来源与署名](制作文件/ATTRIBUTION.md)。
