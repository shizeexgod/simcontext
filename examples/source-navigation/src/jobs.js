export const jobKinds = ["dock", "warehouse"];
export function startJob(jobId) {
  return { jobId, state: "started" };
}
export default class HarborJobs {
  finishJob(jobId) {
    return { jobId, state: "finished" };
  }
}
