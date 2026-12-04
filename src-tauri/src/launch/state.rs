use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchState {
    Idle,
    Checking,
    Downloading,
    Validating,
    Launching,
    Running,
    Exited,
    Crashed,
    Error,
}

impl LaunchState {
    pub fn is_busy(self) -> bool {
        !matches!(self, LaunchState::Idle | LaunchState::Exited | LaunchState::Crashed | LaunchState::Error)
    }

    pub fn can_transition_to(self, next: LaunchState) -> bool {
        match self {
            LaunchState::Idle => matches!(next, LaunchState::Checking),
            LaunchState::Checking => matches!(next, LaunchState::Downloading | LaunchState::Launching | LaunchState::Error),
            LaunchState::Downloading => matches!(next, LaunchState::Checking | LaunchState::Validating | LaunchState::Error),
            LaunchState::Validating => matches!(next, LaunchState::Launching | LaunchState::Error),
            LaunchState::Launching => matches!(next, LaunchState::Running | LaunchState::Crashed | LaunchState::Error),
            // Running → Idle：仅用于用户主动取消（cancel_launch）。
            // 与崩溃/正常退出的 Exited/Crashed 区分：cancel 是用户意图，
            // 直接回到 Idle 终态，前端立即允许重新启动。
            LaunchState::Running => matches!(next, LaunchState::Exited | LaunchState::Crashed | LaunchState::Idle),
            LaunchState::Exited | LaunchState::Crashed | LaunchState::Error => matches!(next, LaunchState::Idle),
        }
    }
}
