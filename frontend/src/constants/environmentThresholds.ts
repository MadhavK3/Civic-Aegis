export interface EnvironmentThresholdConfig {
  temp: number;     // Ambient temperature threshold in C (Default: 45)
  humidity: number; // Relative humidity threshold in % (Default: 85)
}

export const DEFAULT_ENVIRONMENT_THRESHOLDS: EnvironmentThresholdConfig = {
  temp: 45.0,
  humidity: 85.0,
};
