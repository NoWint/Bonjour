// src/plugins/builtins/ai/index.ts
// AI Assistant 内置插件：AI 聊天 + 工作流 + 崩溃分析
//
// AI 助手功能包括智能聊天、modpack 安装工作流自动化、崩溃日志分析。
// UI 组件（ChatPanel、CrashAnalysisPanel、WorkflowProgress）由核心 AppShell 渲染。
// 本插件负责：
// - 监听崩溃事件，自动触发崩溃诊断并广播结果
// - 监听工作流完成事件，刷新 UI 状态
import { definePlugin } from '../../core';
import type { PluginContext } from '../../core';
import manifest from './manifest.json';

interface CrashPayload {
  instanceId?: string;
  crashReportPath?: string;
}

export const aiPlugin = definePlugin({
  id: 'com.bonnext.ai',
  name: 'AI Assistant',
  version: '1.0.0',
  description: 'AI chat, workflow automation, and crash analysis',

  activate(ctx: PluginContext) {
    // 监听崩溃事件，触发自动分析
    ctx.events.on('instance:crashed', (data) => {
      const payload = (data ?? {}) as CrashPayload;
      ctx.logger.info('Instance crashed, AI will analyze', payload);
      ctx
        .invoke<{ summary?: string; cause?: string; fixes?: unknown[] }>('diagnose_instance_crash', {
          instanceId: payload.instanceId,
        })
        .then((diagnosis) => {
          ctx.events.emit('ai:crash-analyzed', {
            instanceId: payload.instanceId,
            diagnosis,
          });
          ctx.logger.info('Crash analysis completed:', diagnosis?.summary);
        })
        .catch((e) => {
          ctx.logger.warn('Crash analysis failed', e);
          ctx.events.emit('ai:crash-analysis-failed', {
            instanceId: payload.instanceId,
            error: e instanceof Error ? e.message : String(e),
          });
        });
    });

    ctx.logger.info('AI Assistant plugin activated');
  },

  deactivate() {
    // ctx 自动清理所有注册项
  },
});

export { manifest };
export default aiPlugin;
