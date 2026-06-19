package com.example

import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.example.api.Content
import com.example.api.GeminiClient
import com.example.api.GeminiRequest
import com.example.api.GenerationConfig
import com.example.api.InlineData
import com.example.api.Part
import com.example.api.ThinkingConfig
import com.example.api.getText
import com.example.tutor.*
import com.example.ui.theme.MyApplicationTheme
import kotlinx.coroutines.launch

// --- Specialized Socratic Color Palette ---
val AcademicSlate = Color(0xFF322F26)   // Deep soil charcoal (#3A362D in design spec)
val SocraticSage = Color(0xFF7C8363)    // Sage green (#7C8363 in design spec)
val SocraticSageLight = Color(0xFFECEAE2) // Warm soft linen (#E8E4D9 in design spec)
val SocraticSageMedium = Color(0xFF8B9274) // Medium sage tone
val SoftGold = Color(0xFFD48C70)         // Terracotta accent/coral highlight (#D48C70)
val ParchmentYellow = Color(0xFFF9F7F2)  // Linen cream backdrop (#F9F7F2 in design spec)
val AccentOchre = Color(0xFFD48C70)      // Terracotta highlight for badges
val StudentBlue = Color(0xFFD48C70)      // Student bubble terracotta background
val DarkGridTeal = Color(0x227C8363)     // Soft sage grid line overlay

class MathTutorViewModel : ViewModel() {
    // Math tutor states
    val chatMessages = mutableStateListOf<ChatMessage>()
    var selectedProblem by mutableStateOf<MathProblem?>(null)
    var customImageUri by mutableStateOf<Uri?>(null)
    var customImageBase64 by mutableStateOf<String?>(null)
    var currentStep by mutableStateOf(1)
    val totalSteps = 4

    // Networking triggers
    var isAILoading by mutableStateOf(false)
    var errorMessage by mutableStateOf<String?>(null)

    // Quick Stats / Motivation
    var problemsInteractedCount by mutableStateOf(0)
    var suggestionsSelectedCount by mutableStateOf(0)

    init {
        // Welcoming starter message from Socrates the AI Tutor
        chatMessages.add(
            ChatMessage(
                role = MessageRole.TEACHER,
                text = "Welcome, my friend! I am your Socratic math companion. " +
                        "I am here to explore calculations, curves, and coordinates with you. " +
                        "Instead of giving away the final numerical solutions, I will walk you through, step-by-patient-step. " +
                        "Choose one of our challenges below or upload a photo of your own work, " +
                        "and tell me what math mystery we shall tackle!"
            )
        )
    }

    // Load pre-seeded textbook problem
    fun selectTemplateProblem(problem: MathProblem) {
        resetTutorSessionState()
        selectedProblem = problem
        currentStep = 1
        problemsInteractedCount++

        val studentStarterMessage = ChatMessage(
            role = MessageRole.STUDENT,
            text = "I would like help solving the challenge: '${problem.title}' - ${problem.description}"
        )
        chatMessages.add(studentStarterMessage)
        
        // Push initial Socratic call to Gemini
        triggerTutorResponse(
            initialPrompt = problem.socraticPrompt,
            customImageBase64Payload = null
        )
    }

    // Extract photo coordinates and launch Socratic image study
    fun selectCustomImage(context: Context, uri: Uri) {
        resetTutorSessionState()
        customImageUri = uri
        currentStep = 1
        problemsInteractedCount++

        viewModelScope.launch {
            isAILoading = true
            errorMessage = null
            
            // Convert to Base64 in background
            val base64Text = convertUriToBase64(context, uri)
            if (base64Text.isEmpty()) {
                errorMessage = "Failed to process the math problem photo bytes. Please try another image."
                isAILoading = false
                return@launch
            }
            
            customImageBase64 = base64Text
            chatMessages.add(
                ChatMessage(
                    role = MessageRole.STUDENT,
                    text = "I've uploaded a picture of a mathematics problem. Let's study it!"
                )
            )

            // Submit multi-modal payload
            triggerTutorResponse(
                initialPrompt = MathSocraticPrompts.INITIAL_IMAGE_PROMPT,
                customImageBase64Payload = base64Text
            )
        }
    }

    // Reset current active session to explore a new equation
    fun resetToWelcome() {
        resetTutorSessionState()
        selectedProblem = null
        customImageUri = null
        customImageBase64 = null
        currentStep = 1
        
        chatMessages.clear()
        chatMessages.add(
            ChatMessage(
                role = MessageRole.TEACHER,
                text = "Welcome back to the chalkboard! Select a core calculus math challenge or select a problem photo from your library to start a new Socratic study session."
            )
        )
    }

    private fun resetTutorSessionState() {
        chatMessages.clear()
        errorMessage = null
        isAILoading = false
    }

    // Processes general Socratic text actions (student input)
    fun sendStudentMessage(text: String) {
        if (text.isBlank()) return
        
        val newChat = ChatMessage(role = MessageRole.STUDENT, text = text)
        chatMessages.add(newChat)
        
        triggerTutorResponse(initialPrompt = null, customImageBase64Payload = null)
    }

    // Performs specialized Socratic button action triggers:
    // "Why did we do that?", "Give me a hint", "Next step, please"
    fun triggerSocraticAction(actionPrompt: String) {
        suggestionsSelectedCount++
        
        val actionTextLabel = when (actionPrompt) {
            MathSocraticPrompts.WHY_DID_WE_DO_THAT_PROMPT -> "🧭 Why did we make this step?"
            MathSocraticPrompts.GIVE_ME_A_HINT_PROMPT -> "💡 Can you give me a small hint?"
            MathSocraticPrompts.NEXT_STEP_PROMPT -> "➡️ Let's proceed to the next step, please."
            else -> actionPrompt
        }

        val newMsg = ChatMessage(role = MessageRole.STUDENT, text = actionTextLabel)
        chatMessages.add(newMsg)

        if (actionPrompt == MathSocraticPrompts.NEXT_STEP_PROMPT) {
            if (currentStep < totalSteps) {
                currentStep++
            }
        }

        // Submit the literal text to Gemini contextually
        triggerTutorModelCall(customActionTextText = actionPrompt)
    }

    fun selectStepManually(step: Int) {
        if (step in 1..totalSteps && step != currentStep) {
            currentStep = step
            suggestionsSelectedCount++
            val studentMessage = ChatMessage(
                role = MessageRole.STUDENT,
                text = "Let's review the mathematics and concept of Step $step of the problem."
            )
            chatMessages.add(studentMessage)
            val commandPrompt = "The student has manually selected Step $step of the problem. Please explain/provide the specific Socratic setup or question corresponding to Step $step of this math problem."
            triggerTutorModelCall(customActionTextText = commandPrompt)
        }
    }

    // Standard Gemini Socratic runner
    private fun triggerTutorResponse(initialPrompt: String?, customImageBase64Payload: String?) {
        errorMessage = null
        viewModelScope.launch {
            isAILoading = true
            try {
                val systemContent = Content(parts = listOf(Part(text = MathSocraticPrompts.SYSTEM_INSTRUCTION)))
                val contextHistory = buildGeminiAPIHistory(initialPrompt, customImageBase64Payload)

                val request = GeminiRequest(
                    contents = contextHistory,
                    systemInstruction = systemContent,
                    generationConfig = GenerationConfig(
                        thinkingConfig = ThinkingConfig(thinkingBudget = 2048), // High thinking mode
                        temperature = 0.4f
                    )
                )

                val out = GeminiClient.generateSocraticTutorResponse(request)
                val responseString = out.getText() ?: "I am studying the equations closely. Can you rephrase or show more of the formula?"
                
                chatMessages.add(
                    ChatMessage(
                        role = MessageRole.TEACHER,
                        text = responseString
                    )
                )
            } catch (e: Exception) {
                e.printStackTrace()
                errorMessage = e.localizedMessage ?: "I lost connection to the scholarly board. Please make sure your secrets (GEMINI_API_KEY) are configured."
            } finally {
                isAILoading = false
            }
        }
    }

    // Custom helper to handle action pills that pass direct command text to AI
    private fun triggerTutorModelCall(customActionTextText: String) {
        errorMessage = null
        viewModelScope.launch {
            isAILoading = true
            try {
                val systemContent = Content(parts = listOf(Part(text = MathSocraticPrompts.SYSTEM_INSTRUCTION)))
                
                // Construct history but swap the student's visual label representation with the actual command for the AI
                val contextHistory = buildGeminiAPIHistory(initialPrompt = null, customImageBase64Payload = null)
                
                // Swap last student message's text part with the raw instruction so the model answers the semantic command perfectly
                val modifiedHistory = contextHistory.toMutableList()
                if (modifiedHistory.isNotEmpty()) {
                    val lastTurn = modifiedHistory.last()
                    if (lastTurn.role == "user") {
                        modifiedHistory[modifiedHistory.size - 1] = Content(
                            role = "user",
                            parts = listOf(Part(text = customActionTextText))
                        )
                    }
                }

                val request = GeminiRequest(
                    contents = modifiedHistory,
                    systemInstruction = systemContent,
                    generationConfig = GenerationConfig(
                        thinkingConfig = ThinkingConfig(thinkingBudget = 2048),
                        temperature = 0.35f
                    )
                )

                val out = GeminiClient.generateSocraticTutorResponse(request)
                val responseString = out.getText() ?: "Let's review the current mathematical step again."

                chatMessages.add(
                    ChatMessage(
                        role = MessageRole.TEACHER,
                        text = responseString
                    )
                )
            } catch (e: Exception) {
                e.printStackTrace()
                errorMessage = e.localizedMessage ?: "Failed to generate tutor guidance. Please check internet connection and API health."
            } finally {
                isAILoading = false
            }
        }
    }

    // Constructs the complete dialogue array conforming to Google AI Studio's API structure
    private fun buildGeminiAPIHistory(initialPrompt: String?, customImageBase64Payload: String?): List<Content> {
        val list = mutableListOf<Content>()

        // 1. Initial Prompt with image data if present
        if (customImageBase64Payload != null) {
            list.add(
                Content(
                    role = "user",
                    parts = listOf(
                        Part(inlineData = InlineData(mimeType = "image/jpeg", data = customImageBase64Payload)),
                        Part(text = initialPrompt ?: MathSocraticPrompts.INITIAL_IMAGE_PROMPT)
                    )
                )
            )
        } else if (initialPrompt != null) {
            list.add(
                Content(
                    role = "user",
                    parts = listOf(Part(text = initialPrompt))
                )
            )
        }

        // 2. Map all following message structures
        chatMessages.forEachIndexed { index, msg ->
            // Skip mapping the local starter messages if it was handled as initialPrompt
            if (index == 0 && (initialPrompt != null || customImageBase64Payload != null)) {
                return@forEachIndexed
            }
            if (index == 1 && msg.role == MessageRole.STUDENT && (initialPrompt != null || customImageBase64Payload != null)) {
                return@forEachIndexed
            }

            val apiRole = when (msg.role) {
                MessageRole.STUDENT -> "user"
                MessageRole.TEACHER -> "model"
                else -> null
            }

            if (apiRole != null) {
                // If the message is a student label (from action buttons), we pass its raw text representation
                list.add(
                    Content(
                        role = apiRole,
                        parts = listOf(Part(text = msg.text))
                    )
                )
            }
        }

        return list
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MyApplicationTheme {
                Scaffold(
                    modifier = Modifier.fillMaxSize(),
                    containerColor = ParchmentYellow
                ) { innerPadding ->
                    MathTutorApplicationScreen(
                        modifier = Modifier.padding(innerPadding)
                    )
                }
            }
        }
    }
}

@Composable
fun MathTutorApplicationScreen(
    modifier: Modifier = Modifier,
    viewModel: MathTutorViewModel = viewModel()
) {
    val context = LocalContext.current

    // Launcher for Custom Math photo uploads
    val imageLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri != null) {
            viewModel.selectCustomImage(context, uri)
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ParchmentYellow)
    ) {
        // --- High-Grade Scholarly Blackboard Header ---
        HeaderSection()

        // --- Active Workspace Router ---
        Crossfade(
            targetState = (viewModel.selectedProblem != null || viewModel.customImageUri != null),
            animationSpec = tween(durationMillis = 400),
            label = "ScreenTransition"
        ) { isWorkspaceActive ->
            if (isWorkspaceActive) {
                ActiveStudyWorkspaceScreen(
                    viewModel = viewModel,
                    onSolveAnother = { viewModel.resetToWelcome() }
                )
            } else {
                WelcomeDashboardScreen(
                    viewModel = viewModel,
                    onOpenFilePicker = { imageLauncher.launch("image/*") }
                )
            }
        }
    }
}

@Composable
fun HeaderSection() {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(AcademicSlate)
            .padding(horizontal = 24.dp, vertical = 20.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .clip(CircleShape)
                        .background(SoftGold)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "SOCRATIC MATH COMPANION",
                    style = MaterialTheme.typography.titleMedium.copy(
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.5.sp,
                        fontFamily = FontFamily.Serif
                    )
                )
            }
            Text(
                text = "Sit with a patient teacher, not a calculator.",
                style = MaterialTheme.typography.labelSmall.copy(
                    color = SocraticSageMedium,
                    letterSpacing = 0.5.sp
                )
            )
        }

        // Academic Emblem
        Box(
            modifier = Modifier
                .border(1.dp, SoftGold.copy(alpha = 0.5f), RoundedCornerShape(4.dp))
                .padding(horizontal = 10.dp, vertical = 4.dp)
        ) {
            Text(
                text = "Σ + ∫",
                color = SoftGold,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Serif
            )
        }
    }
}

@Composable
fun WelcomeDashboardScreen(
    viewModel: MathTutorViewModel,
    onOpenFilePicker: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // --- Warm Classroom Manifesto Banner ---
        Card(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 24.dp),
            colors = CardDefaults.cardColors(containerColor = SocraticSageLight),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, SocraticSage.copy(alpha = 0.3f))
        ) {
            Row(
                modifier = Modifier.padding(20.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "✍️",
                    fontSize = 32.sp,
                    modifier = Modifier.padding(end = 16.dp)
                )
                Column {
                    Text(
                        text = "The Socratic Philosophy",
                        style = MaterialTheme.typography.titleMedium.copy(
                            color = SocraticSage,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Serif
                        )
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "I won't just spoil answers. Instead, we'll decompose problems into single steps. If you wonder why we do something, click \"Why did we do that?\" for a conceptual deep-dive before continuing.",
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = AcademicSlate,
                            lineHeight = 20.sp
                        )
                    )
                }
            }
        }

        // --- PRE-SEEDED MATHEMATICAL WORKBOOK CARDS ---
        Text(
            text = "Select a Textbook Challenge",
            style = MaterialTheme.typography.titleMedium.copy(
                color = AcademicSlate,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Serif
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 12.dp)
        )

        Column(
            verticalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            SAMPLE_MATH_PROBLEMS.forEach { problem ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { viewModel.selectTemplateProblem(problem) },
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, Color(0xFFEEEEEE))
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = problem.category.uppercase(),
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = SocraticSageMedium,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.sp
                                )
                            )

                            // Difficulty status chip
                            Box(
                                modifier = Modifier
                                    .background(
                                        color = if (problem.difficulty == "Hard") AccentOchre.copy(alpha = 0.15f)
                                        else SocraticSageMedium.copy(alpha = 0.15f),
                                        shape = RoundedCornerShape(100.dp)
                                    )
                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = problem.difficulty,
                                    color = if (problem.difficulty == "Hard") AccentOchre else SocraticSage,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(6.dp))
                        
                        Text(
                            text = problem.title,
                            style = MaterialTheme.typography.titleMedium.copy(
                                color = AcademicSlate,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Serif
                            )
                        )

                        Text(
                            text = problem.description,
                            style = MaterialTheme.typography.bodySmall.copy(
                                color = Color.Gray,
                                lineHeight = 16.sp
                            ),
                            modifier = Modifier.padding(vertical = 6.dp)
                        )

                        // Elegant Formula Chalk Box
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(AcademicSlate, RoundedCornerShape(6.dp))
                                .padding(12.dp)
                        ) {
                            Text(
                                text = problem.formulaText,
                                style = MaterialTheme.typography.titleMedium.copy(
                                    color = SoftGold,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 14.sp
                                )
                            )
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        // Visual Preview Badge
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "📐 Tap to model & interact with geometry",
                                color = SocraticSage,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(30.dp))

        // --- METADATA IMAGE PHOTO UPLOAD ACTION CARD ---
        Text(
            text = "Have Your Own Problem?",
            style = MaterialTheme.typography.titleMedium.copy(
                color = AcademicSlate,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Serif
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 12.dp)
        )

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 40.dp),
            colors = CardDefaults.cardColors(containerColor = Color.White),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(2.dp, Brush.linearGradient(listOf(SocraticSageMedium, SoftGold)))
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "📸",
                    fontSize = 36.sp
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "Camera & File Upload",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = AcademicSlate
                    )
                )
                Text(
                    text = "Select a workspace picture or snapshot an equation (Algebra, Calculus, Matrices) with your device camera to load them instantly.",
                    style = MaterialTheme.typography.bodySmall.copy(
                        color = Color.Gray,
                        textAlign = TextAlign.Center
                    ),
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                )

                Spacer(modifier = Modifier.height(12.dp))

                Button(
                    onClick = onOpenFilePicker,
                    colors = ButtonDefaults.buttonColors(containerColor = SocraticSage),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Text(
                        text = "Pick Math Photo",
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}

@Composable
fun ActiveStudyWorkspaceScreen(
    viewModel: MathTutorViewModel,
    onSolveAnother: () -> Unit
) {
    var studentInput by remember { mutableStateOf("") }
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()

    // Slide up/scroll chat dynamically when dialogue updates
    LaunchedEffect(viewModel.chatMessages.size) {
        if (viewModel.chatMessages.isNotEmpty()) {
            scope.launch {
                listState.animateScrollToItem(viewModel.chatMessages.size - 1)
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // --- High-Grade Interactive Socratic Advancement Stepper ---
        SocraticProgressStepper(viewModel = viewModel)

        // Capture device layout orientation and design high density bento components
        BoxWithConstraints(modifier = Modifier.weight(1f)) {
            val isTabletSize = maxWidth > 650.dp

            if (isTabletSize) {
                // Tablet layout splits left / right
                Row(modifier = Modifier.fillMaxSize()) {
                    // Left Column: Graphic chalkboard
                    Column(
                        modifier = Modifier
                            .weight(1.1f)
                            .fillMaxHeight()
                            .background(ParchmentYellow)
                            .border(1.dp, Color(0xFFE2E8F0))
                            .padding(16.dp)
                    ) {
                        ActiveVisualizationCard(
                            viewModel = viewModel,
                            modifier = Modifier.weight(1f),
                            onSolveAnother = onSolveAnother
                        )
                    }

                    // Right Column: Socratic Chat Box
                    Column(
                        modifier = Modifier
                            .weight(1.2f)
                            .fillMaxHeight()
                            .background(Color.White)
                    ) {
                        ChatThreadAndPanel(
                            viewModel = viewModel,
                            studentInput = studentInput,
                            onInputChange = { studentInput = it },
                            onSendMessage = {
                                viewModel.sendStudentMessage(studentInput)
                                studentInput = ""
                            },
                            listState = listState,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            } else {
                // Mobile layout puts the visualization layout on top, chat on bottom
                Column(modifier = Modifier.fillMaxSize()) {
                    // Top compartment: Visualization (fixed low height)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(240.dp)
                            .background(ParchmentYellow)
                            .padding(10.dp)
                    ) {
                        ActiveVisualizationCard(
                            viewModel = viewModel,
                            modifier = Modifier.fillMaxSize(),
                            onSolveAnother = onSolveAnother
                        )
                    }

                    // Bottom compartment: Chat thread
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .background(Color.White)
                    ) {
                        ChatThreadAndPanel(
                            viewModel = viewModel,
                            studentInput = studentInput,
                            onInputChange = { studentInput = it },
                            onSendMessage = {
                                viewModel.sendStudentMessage(studentInput)
                                studentInput = ""
                            },
                            listState = listState,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SocraticProgressStepper(
    viewModel: MathTutorViewModel,
    modifier: Modifier = Modifier
) {
    val current = viewModel.currentStep
    val total = viewModel.totalSteps

    val stepsList = listOf(
        "Decompose" to "Decomposing equation parameters",
        "Concept" to "Socratic guidelines and theorems",
        "Deep Calc" to "Interactive chalkboard derivation steps",
        "Reflect" to "Simplify, consolidate and generalize study"
    )

    Card(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, SocraticSageLight),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        shape = RoundedCornerShape(16.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            // Header describing active progress
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "🎓 CLASSROOM MILESTONE",
                        style = MaterialTheme.typography.labelSmall.copy(
                            color = SocraticSageMedium,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.sp
                        )
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Step $current of $total : ${stepsList[current - 1].first}",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = AcademicSlate,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Serif
                        )
                    )
                }

                // Smooth mini horizontal progression bar with gradient matching Natural Tones
                Box(
                    modifier = Modifier
                        .width(90.dp)
                        .height(6.dp)
                        .clip(RoundedCornerShape(100.dp))
                        .background(SocraticSageLight)
                ) {
                    val progressFraction = current.toFloat() / total.toFloat()
                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .fillMaxWidth(progressFraction)
                            .background(
                                brush = Brush.horizontalGradient(
                                    listOf(SocraticSage, SoftGold)
                                )
                            )
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Horizontally aligned visual Stepper Nodes
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                for (i in 1..total) {
                    val stepIndex = i
                    val isCompleted = stepIndex < current
                    val isActive = stepIndex == current
                    val stepData = stepsList[i - 1]

                    Row(
                        modifier = Modifier
                            .weight(1f, fill = true)
                            .clickable { viewModel.selectStepManually(stepIndex) }
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        // Numeric circle button for the step
                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(
                                    color = when {
                                        isActive -> SoftGold
                                        isCompleted -> SocraticSage
                                        else -> SocraticSageLight
                                    }
                                )
                                .border(
                                    width = if (isActive) 1.5.dp else 1.dp,
                                    color = if (isActive) AcademicSlate else Color.Transparent,
                                    shape = CircleShape
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            if (isCompleted) {
                                Text(
                                    text = "✓",
                                    color = Color.White,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            } else {
                                Text(
                                    text = "$stepIndex",
                                    color = if (isActive) Color.White else AcademicSlate.copy(alpha = 0.6f),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }

                        Spacer(modifier = Modifier.width(6.dp))

                        // Labels showing step titles (condensed)
                        Column(
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(
                                text = stepData.first,
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = if (isActive) AcademicSlate else AcademicSlate.copy(alpha = 0.5f),
                                    fontWeight = if (isActive) FontWeight.Bold else FontWeight.Normal,
                                    fontFamily = FontFamily.Serif,
                                    fontSize = 11.sp
                                ),
                                maxLines = 1
                            )
                        }

                        // Connecting line logic between steps (excluding the last child)
                        if (stepIndex < total) {
                            Box(
                                modifier = Modifier
                                    .padding(horizontal = 6.dp)
                                    .weight(0.15f)
                                    .height(2.dp)
                                    .background(
                                        color = if (stepIndex < current) SocraticSage else SocraticSageLight
                                    )
                            )
                        }
                    }
                }
            }
        }
    }
}


@Composable
fun ActiveVisualizationCard(
    viewModel: MathTutorViewModel,
    modifier: Modifier = Modifier,
    onSolveAnother: () -> Unit
) {
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        border = BorderStroke(1.dp, Color(0xFFFFECE0).copy(alpha = 0.5f))
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Chalkboard Plot",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.Bold,
                        color = AcademicSlate,
                        fontFamily = FontFamily.Serif
                    )
                )

                TextButton(
                    onClick = onSolveAnother,
                    colors = ButtonDefaults.textButtonColors(contentColor = SocraticSage)
                ) {
                    Text(
                        text = "← Solve Another",
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp
                    )
                }
            }

            // Sub-box rendering either dynamic canvas equations or uploaded math photo
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0xFFFAFAFA))
                    .border(1.dp, Color(0xFFAEC4B5).copy(alpha = 0.3f)),
                contentAlignment = Alignment.Center
            ) {
                if (viewModel.customImageUri != null) {
                    AsyncImage(
                        model = viewModel.customImageUri,
                        contentDescription = "Uploaded problem photo studied",
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Fit
                    )
                } else if (viewModel.selectedProblem != null) {
                    viewModel.selectedProblem!!.DrawVisualization(modifier = Modifier.fillMaxSize())
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            // Display active equations info badge
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = SocraticSageLight,
                shape = RoundedCornerShape(8.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text(
                        text = viewModel.selectedProblem?.title ?: "Custom Picture Study Mode",
                        fontWeight = FontWeight.Bold,
                        color = SocraticSage,
                        fontSize = 13.sp
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = viewModel.selectedProblem?.formulaText ?: "Analyzing mathematical expressions inside visual frame...",
                        style = MaterialTheme.typography.bodySmall.copy(
                            color = AcademicSlate,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    )
                }
            }
        }
    }
}

@Composable
fun ChatThreadAndPanel(
    viewModel: MathTutorViewModel,
    studentInput: String,
    onInputChange: (String) -> Unit,
    onSendMessage: () -> Unit,
    listState: androidx.compose.foundation.lazy.LazyListState,
    modifier: Modifier = Modifier
) {
    Column(modifier = modifier) {
        // Scrollable Chat Message List
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(viewModel.chatMessages) { message ->
                ChatMessageBubble(message = message)
            }

            // Encouraging AI Chalkboard loader spinner
            if (viewModel.isAILoading) {
                item {
                    TeacherChatLoadingBubble()
                }
            }

            // Error log presentation
            if (viewModel.errorMessage != null) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color(0xFFFDE8E8)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 8.dp),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "Teacher Interruption:",
                                fontWeight = FontWeight.Bold,
                                color = Color.Red,
                                fontSize = 13.sp
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = viewModel.errorMessage!!,
                                color = Color.DarkGray,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }
        }

        // --- SOCRATIC INTERACTIVE CONTROL SYSTEM PANEL ---
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(ParchmentYellow)
                .border(BorderStroke(1.dp, Color(0xFFE2E8F0)))
                .padding(12.dp)
        ) {
            // Proactive Socratic Action Pills: 🧭 "Why?", 💡 "Hint", ➡️ "Next"
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(bottom = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                AssistChip(
                    onClick = { viewModel.triggerSocraticAction(MathSocraticPrompts.WHY_DID_WE_DO_THAT_PROMPT) },
                    label = { Text("🧭 Why did we do that?", fontWeight = FontWeight.Bold) },
                    colors = AssistChipDefaults.assistChipColors(containerColor = Color.White),
                    border = BorderStroke(1.5.dp, SoftGold)
                )

                AssistChip(
                    onClick = { viewModel.triggerSocraticAction(MathSocraticPrompts.GIVE_ME_A_HINT_PROMPT) },
                    label = { Text("💡 Give me a hint", fontWeight = FontWeight.SemiBold) },
                    colors = AssistChipDefaults.assistChipColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, SocraticSageMedium)
                )

                AssistChip(
                    onClick = { viewModel.triggerSocraticAction(MathSocraticPrompts.NEXT_STEP_PROMPT) },
                    label = { Text("➡️ Next step", fontWeight = FontWeight.SemiBold) },
                    colors = AssistChipDefaults.assistChipColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, AcademicSlate.copy(alpha = 0.5f))
                )
            }

            // Keyboard/text submit row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = studentInput,
                    onValueChange = onInputChange,
                    placeholder = { Text("Write your attempt or question...", fontSize = 14.sp) },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(8.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = SocraticSage,
                        unfocusedBorderColor = Color(0xFFCCCCCC),
                        focusedContainerColor = Color.White,
                        unfocusedContainerColor = Color.White
                    ),
                    textStyle = LocalTextStyle.current.copy(fontSize = 14.sp),
                    maxLines = 3
                )

                Spacer(modifier = Modifier.width(8.dp))

                Button(
                    onClick = onSendMessage,
                    enabled = studentInput.isNotBlank() && !viewModel.isAILoading,
                    colors = ButtonDefaults.buttonColors(containerColor = SocraticSage),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.height(52.dp)
                ) {
                    Text(
                        text = "Send",
                        color = Color.White,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
            
            Spacer(modifier = Modifier.height(4.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Learning sessions: ${viewModel.problemsInteractedCount}  •  Interactions: ${viewModel.suggestionsSelectedCount}",
                    fontSize = 10.sp,
                    color = Color.Gray
                )
                Text(
                    text = "Socratic AI Active",
                    fontSize = 10.sp,
                    color = SocraticSageMedium,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
fun ChatMessageBubble(message: ChatMessage) {
    val isUser = message.role == MessageRole.STUDENT
    
    Box(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = if (isUser) Alignment.CenterEnd else Alignment.CenterStart
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(0.9f),
            horizontalAlignment = if (isUser) Alignment.End else Alignment.Start
        ) {
            // Label tag above bubbles
            Text(
                text = if (isUser) "Student" else "Teacher",
                style = MaterialTheme.typography.labelSmall.copy(
                    color = if (isUser) SocraticSageMedium else AcademicSlate.copy(alpha = 0.5f),
                    fontWeight = FontWeight.Bold
                ),
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
            )

            Card(
                colors = CardDefaults.cardColors(
                    containerColor = if (isUser) StudentBlue else Color.White
                ),
                shape = RoundedCornerShape(
                    topStart = 12.dp,
                    topEnd = 12.dp,
                    bottomStart = if (isUser) 12.dp else 0.dp,
                    bottomEnd = if (isUser) 0.dp else 12.dp
                ),
                border = BorderStroke(
                    width = 1.dp,
                    color = if (isUser) StudentBlue else SocraticSage.copy(alpha = 0.15f)
                ),
                elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = message.text,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            color = if (isUser) Color.White else AcademicSlate,
                            lineHeight = 20.sp,
                            fontFamily = if (isUser) FontFamily.Default else FontFamily.Serif
                        )
                    )
                }
            }
        }
    }
}

@Composable
fun TeacherChatLoadingBubble() {
    Box(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = Alignment.CenterStart
    ) {
        Card(
            colors = CardDefaults.cardColors(containerColor = Color.White),
            shape = RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp, bottomEnd = 12.dp),
            border = BorderStroke(1.dp, SocraticSage.copy(alpha = 0.15f)),
            modifier = Modifier.fillMaxWidth(0.85f)
        ) {
            Row(
                modifier = Modifier.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    color = SocraticSage,
                    strokeWidth = 2.dp
                )
                Spacer(modifier = Modifier.width(12.dp))
                Text(
                    text = "Socrates is thinking and sketching steps...",
                    fontSize = 13.sp,
                    color = Color.Gray,
                    fontFamily = FontFamily.Serif
                )
            }
        }
    }
}
