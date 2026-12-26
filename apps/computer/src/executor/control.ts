/** @file Address the local supervisor when Server asks a Computer to stop its executor. */

/** Connect only to the supervisor socket owned by the Computer's root process. */
export const supervisorSocket = '/run/executor/supervisor/control.sock';

/** Require a stop receipt from this fixed endpoint before handing control to a member. */
export const stopPath = '/stop';
