package com.relife.mobile

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

class ReLifeNotificationWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        NotificationHelper.syncAndNotify(applicationContext)
        return Result.success()
    }
}
