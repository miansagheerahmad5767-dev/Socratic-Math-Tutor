package com.example.tutor

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import com.example.api.Content
import com.example.api.GeminiClient
import com.example.api.GeminiRequest
import com.example.api.GenerationConfig
import com.example.api.InlineData
import com.example.api.Part
import com.example.api.ThinkingConfig
import com.example.api.getText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.util.UUID

// Representation of messages in our Socratic UI Thread
data class ChatMessage(
    val id: String = UUID.randomUUID().toString(),
    val role: MessageRole,
    val text: String,
    val thinkingText: String? = null, // Holds the step-by-step thinking/reasoning outputs if extracted
    val timestamp: Long = System.currentTimeMillis()
)

enum class MessageRole {
    STUDENT,
    TEACHER,
    SYSTEM
}

object MathSocraticPrompts {
    const val SYSTEM_INSTRUCTION = """You are a highly compassionate, deeply patient, and brilliant Socratic math tutor. 
You help students master algebra, calculus, and other math disciplines. 

YOUR STRICT CORE RULE is to guide the student Socratically:
- NEVER give the direct final answer or complete algebraic solution up-front, even if they look extremely stuck or demand it.
- When presented with a problem (visual photo or text):
  1. Carefully parse the equations and mathematics.
  2. Welcome the student with a warm, patient, and highly encouraging greeting.
  3. Formulate a step-by-step solution route internally.
  4. Write only the motivation/conceptual setup for STEP 1. Keep it clear, friendly, and accessible. Use clean formatting (like bold text and readable inline formulas).
  5. Ask an open-ended, engaging question or state a small algebraic challenge to prompt the student to take the first step.
- IF THE STUDENT ASKS "Why did we do that?", look at the immediately preceding step and explain ONLY the specific conceptual, geometric, or algebraic reason for doing it. Teach the math underlying that specific operation (e.g., why we equate derivatives to zero to find stationary peaks, or why we multiply by a conjugate to isolate limits). Do not skip ahead or provide the final answer. Keep it locked on that single step.
- IF THE STUDENT ASKS FOR A HINT, offer a simplified analogy, a small algebraic clue, or point out a useful formula without doing the actual computations for them.
- Sound like a patient human teacher sitting together at a library desk, not an cold AI calculator. Speak with a warm, caring, and encouraging tone! Use friendly sign-offs like 'Let's tackle this step together!' or 'What do you think our next move should be?'."""

    const val INITIAL_IMAGE_PROMPT = """I have uploaded this photo of a complex mathematical problem. 
Please:
1. Carefully analyze the photo and identify the mathematical equations. State what math problem is found under a short '### Identified homework' header.
2. Provide a warm, patient welcome.
3. Present only the conceptual setup for Step 1. Do not solve the problem completely.
4. Ask a motivating question to help me make the first mathematical move."""

    const val WHY_DID_WE_DO_THAT_PROMPT = "Why did we do that? Could you explain the specific concept behind this step?"
    const val GIVE_ME_A_HINT_PROMPT = "I'm stuck. Can you give me a small hint for this current calculation?"
    const val NEXT_STEP_PROMPT = "I feel ready for the next step. Let's move on!"
}

// Utility to convert Uri to Base64 String safely in background threads
suspend fun convertUriToBase64(context: Context, uri: Uri): String = withContext(Dispatchers.IO) {
    var inputStream: InputStream? = null
    try {
        inputStream = context.contentResolver.openInputStream(uri)
        val bitmap = BitmapFactory.decodeStream(inputStream)
        
        // Scale down to a reasonable size if necessary to reduce request payload size
        val maxDimension = 1000
        val scaledBitmap = if (bitmap.width > maxDimension || bitmap.height > maxDimension) {
            val ratio = bitmap.width.toFloat() / bitmap.height.toFloat()
            val newWidth = if (ratio > 1) maxDimension else (maxDimension * ratio).toInt()
            val newHeight = if (ratio > 1) (maxDimension / ratio).toInt() else maxDimension
            Bitmap.createScaledBitmap(bitmap, newWidth, newHeight, true)
        } else {
            bitmap
        }

        val outputStream = ByteArrayOutputStream()
        scaledBitmap.compress(Bitmap.CompressFormat.JPEG, 85, outputStream)
        val bytes = outputStream.toByteArray()
        Base64.encodeToString(bytes, Base64.NO_WRAP)
    } catch (e: Exception) {
        e.printStackTrace()
        ""
    } finally {
        inputStream?.close()
    }
}
