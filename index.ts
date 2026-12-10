import axios_static, { AxiosInstance, AxiosResponse, AxiosStatic, InternalAxiosRequestConfig } from "axios";
import { AxiosErrorMetric, AxiosRequestMetric, AxiosResponseMetric, useRequestMetric, useResponseMetric } from "axios-metric";
import { LogLevel, Logger } from "logger";

/**
 * Functions that decide what is logged as the `meta` of an entry, e.g. to mask secrets.
 *
 * Each one is called just before the entry is logged, and what it returns is logged in place of
 * the metric. A stage without a function logs the metric as it is.
 *
 * A function must return a new value. It must not change the metric, the config, the response or
 * the error it is given: they are the real objects of the request (the request metric's `headers`
 * are the headers being sent).
 */
export type AxiosMetricLoggerTransform = {
  request?: (metric: AxiosRequestMetric, config: InternalAxiosRequestConfig<any>) => unknown;
  response?: (metric: AxiosResponseMetric, response: AxiosResponse<any, any>) => unknown;
  error?: (metric: AxiosErrorMetric, error: unknown) => unknown;
};

export type AxiosMetricLoggerOptions = {
  req_metric_enabled: boolean;
  req_metric_level: LogLevel;
  res_metric_enabled: boolean;
  res_metric_level: LogLevel;
  err_metric_enabled: boolean;
  err_metric_level: LogLevel;

  /**
   * This option remove the request object from the AxiosError.
   * ```ts
   * delete error.request
   * delete error.response.request
   * ```
   */
  shortend_axios_error: boolean;

  /**
   * See {@link AxiosMetricLoggerTransform}. In a request's `log_options`, a function given for a
   * stage replaces the global one for that request.
   */
  transform: AxiosMetricLoggerTransform;
};

declare module "axios-metric" {
  export interface Metadata {
    reference_id?: string;
    log_options?: Partial<AxiosMetricLoggerOptions>;
  }
};

export function use(
  axios: AxiosStatic | AxiosInstance,
  logger: Logger,
  options: Partial<AxiosMetricLoggerOptions>,
) {
  const g_req_metric_enabled = options.req_metric_enabled ?? true;
  const g_res_metric_enabled = options.res_metric_enabled ?? true;
  const g_err_metric_enabled = options.err_metric_enabled ?? true;
  const g_req_metric_level = options.req_metric_level ?? "info";
  const g_res_metric_level = options.res_metric_level ?? "info";
  const g_err_metric_level = options.err_metric_level ?? "error";
  const g_shortend_axios_error = options.shortend_axios_error ?? true;
  const g_transform = options.transform;

  // Always installed: it records the start time that the response and error metrics need.
  // req_metric_enabled only decides whether the request metric is logged.
  useRequestMetric(axios, (metric, config) => {
    const metadata = config.metadata;
    const reference_id = metadata.reference_id;
    const log_options = config.metadata.log_options;
    const enabled = log_options?.req_metric_enabled ?? g_req_metric_enabled;
    if (enabled) {
      const log_level = log_options?.req_metric_level ?? g_req_metric_level;
      const transform = log_options?.transform?.request ?? g_transform?.request;
      const meta = transform ? transform(metric, config) : metric;
      logger.log(log_level, {
        reference_id,
        message: "Axios request metric.",
        type: typeof meta,
        meta,
      });
    }
  });

  if (g_res_metric_enabled) {
    useResponseMetric(
      axios,
      function(metric, res) {
        const metadata = res.config?.metadata;
        const reference_id = metadata?.reference_id;
        const log_options = metadata?.log_options;
        const enabled = log_options?.res_metric_enabled ?? g_res_metric_enabled;
        if (enabled) {
          const log_level = log_options?.res_metric_level ?? g_res_metric_level;
          const transform = log_options?.transform?.response ?? g_transform?.response;
          const meta = transform ? transform(metric, res) : metric;
          logger.log(log_level, {
            reference_id,
            message: "Axios response metric.",
            type: typeof meta,
            meta,
          });
        }
      },
      g_err_metric_enabled
        ? function(metric, err) {
          let reference_id: string | undefined = undefined;
          let log_options: Partial<AxiosMetricLoggerOptions> | undefined = undefined;
          if (axios_static.isAxiosError(err)) {
            reference_id = err.config?.metadata?.reference_id;
            log_options = err.config?.metadata?.log_options;
            const shortend_axios_error = log_options?.shortend_axios_error ?? g_shortend_axios_error;
            if (shortend_axios_error) {
              delete err.request;
              delete err.response?.request;
            }
          }
          const enabled = log_options?.err_metric_enabled ?? g_err_metric_enabled;
          if (enabled) {
            const log_level = log_options?.err_metric_level ?? g_err_metric_level;
            const transform = log_options?.transform?.error ?? g_transform?.error;
            const meta = transform ? transform(metric, err) : metric;
            logger.log(log_level, {
              reference_id,
              message: "Axios error metric.",
              type: typeof meta,
              meta,
            });
          }
        }
        : null
    );
  }
};
