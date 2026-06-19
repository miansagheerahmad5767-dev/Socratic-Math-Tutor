package com.example.tutor

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import kotlin.math.exp
import kotlin.math.pow

data class MathProblem(
    val id: String,
    val title: String,
    val category: String,
    val description: String,
    val formulaText: String,
    val difficulty: String,
    val hintText: String,
    val socraticPrompt: String,
    // Base64-encoded representation of a simulated mathematical diagram
    val base64ImageText: String
) {
    @Composable
    fun DrawVisualization(modifier: Modifier = Modifier) {
        when (id) {
            "descartes" -> DescartesCurvePlot(modifier)
            "optimization" -> OptimizationPlot(modifier)
            "planes" -> PlanesPlot(modifier)
            "integral" -> IntegralPlot(modifier)
            else -> DefaultGraphPlot(modifier)
        }
    }
}

// Pre-seeded high quality mathematical problems
val SAMPLE_MATH_PROBLEMS = listOf(
    MathProblem(
        id = "optimization",
        title = "Calculus Optimization",
        category = "Calculus",
        description = "Find the dimensions of a rectangle with a perimeter of 100 meters that encloses the maximum area.",
        formulaText = "Maximize A = x * y subject to 2x + 2y = 100",
        difficulty = "Medium",
        hintText = "Express y in terms of x using the perimeter constraint (y = 50 - x), and plug it into the area equation to get a single-variable quadratic function.",
        socraticPrompt = "Here is an optimization problem in single-variable calculus: 'Find the dimensions of a rectangle with perimeter 100 meters that encloses the maximum area.' Show me Step 1, guiding me on how to set up the area function f(x) and its domain, without revealing the derivative or the final dimension. Ask a stimulating, warm question to let me take the first step.",
        base64ImageText = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" // Standard pixel spacer
    ),
    MathProblem(
        id = "descartes",
        title = "Implicit Curve Differentiation",
        category = "Calculus",
        description = "Find dy/dx for the algebraic implicit curve known as the Folium of Descartes.",
        formulaText = "x³ + y³ = 6xy",
        difficulty = "Hard",
        hintText = "Use the chain rule on y³ to write 3y²(dy/dx) and apply the product rule on the right-hand side 6xy.",
        socraticPrompt = "I am studying implicit differentiation. Find dy/dx for the Folium of Descartes: x^3 + y^3 = 6xy. Walk me through Step 1 only: differentiating both sides with respect to x. Remind me of the Chain Rule and Product Rule, but let me do the final combination. Ask a curious question to prompt me.",
        base64ImageText = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    ),
    MathProblem(
        id = "planes",
        title = "System of Linear Equations",
        category = "Algebra",
        description = "Find the unique point of intersection of three spatial planes given by this algebraic system.",
        formulaText = "3x + 2y - z = 1\n2x - 2y + 4z = -2\n-x + 0.5y - z = 0",
        difficulty = "Medium",
        hintText = "Try adding the first two equations to eliminate y, or use Gaussian elimination to write the system in upper triangular form.",
        socraticPrompt = "I have a system of linear equations in three variables: [Equation 1: 3x + 2y - z = 1], [Equation 2: 2x - 2y + 4z = -2], [Equation 3: -x + 0.5y - z = 0]. Help me solve it Socratically. Walk me through the first row operation or elimination step only. Let me complete the calculation.",
        base64ImageText = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    ),
    MathProblem(
        id = "integral",
        title = "Definite Integration by Parts",
        category = "Calculus",
        description = "Evaluate the definite integral of x times the exponential function from 0 to 1.",
        formulaText = "∫[0 to 1] x * e^(2x) dx",
        difficulty = "Hard",
        hintText = "Let u = x and dv = e^(2x) dx. Remember that ∫ u dv = u*v - ∫ v du.",
        socraticPrompt = "I need to solve the definite integral of x * e^(2x) dx from x=0 to x=1. Let's do this sequentially under Socratic guidance. Show me Step 1: choosing the components u and dv using the IBP heuristic. Don't integrate yet. Ask me what the resulting du and v should be.",
        base64ImageText = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
)

// --- Custom Geometry Visualizers for Mathematical Aesthetics ---

@Composable
fun DrawerPaperGrid(drawBody: androidx.compose.ui.graphics.drawscope.DrawScope.() -> Unit) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(180.dp)
    ) {
        val width = size.width
        val height = size.height

        // Draw graph paper grid background
        val gridSpacing = 20.dp.toPx()
        val gridColor = Color(0xFFE8E4D9) // Warm linen/sage soft grid to match Natural Tones theme

        // Horizontal lines
        var y = 0f
        while (y < height) {
            drawLine(
                color = gridColor,
                start = Offset(0f, y),
                end = Offset(width, y),
                strokeWidth = 1f
            )
            y += gridSpacing
        }

        // Vertical lines
        var x = 0f
        while (x < width) {
            drawLine(
                color = gridColor,
                start = Offset(x, 0f),
                end = Offset(x, height),
                strokeWidth = 1f
            )
            x += gridSpacing
        }

        drawBody()
    }
}

@Composable
fun DescartesCurvePlot(modifier: Modifier = Modifier) {
    DrawerPaperGrid {
        val centerX = size.width / 2f
        val centerY = size.height / 2f
        val scale = 14f

        // Draw Axes
        drawLine(
            color = Color(0xFF90A4AE),
            start = Offset(0f, centerY),
            end = Offset(size.width, centerY),
            strokeWidth = 2f
        )
        drawLine(
            color = Color(0xFF90A4AE),
            start = Offset(centerX, 0f),
            end = Offset(centerX, size.height),
            strokeWidth = 2f
        )

        // Draw Asymptote line: x + y + 2 = 0 => y = -x - 2
        // In screen coordinates: x_screen = centerX + x*scale => x = (x_screen - centerX)/scale
        // y_screen = centerY - y*scale => y = (centerY - y_screen)/scale
        val asymptotePath = Path().apply {
            val startX = -10f
            val startY = -startX - 6f
            moveTo(centerX + startX * scale, centerY - startY * scale)
            val endX = 10f
            val endY = -endX - 6f
            lineTo(centerX + endX * scale, centerY - endY * scale)
        }
        drawPath(
            path = asymptotePath,
            color = Color(0xFFE57373),
            style = Stroke(width = 1.dp.toPx(), pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(10f, 10f), 0f))
        )

        // Plot Folium of Descartes
        val path = Path()
        var first = true

        // Parametric t range: -0.9 to 10
        for (i in -90..500 step 2) {
            val t = i / 100f
            if (t == -1f) continue
            val denom = 1f + t.pow(3)
            if (kotlin.math.abs(denom) < 0.05f) continue

            // scale parameter a = 12
            val a = 11f
            val px = (3f * a * t) / denom
            val py = (3f * a * t.pow(2)) / denom

            val sx = centerX + px * scale
            val sy = centerY - py * scale

            if (sx >= 0 && sx <= size.width && sy >= 0 && sy <= size.height) {
                if (first) {
                    path.moveTo(sx, sy)
                    first = false
                } else {
                    path.lineTo(sx, sy)
                }
            }
        }
        drawPath(path = path, color = Color(0xFF1E88E5), style = Stroke(width = 3.dp.toPx()))

        // Text coordinate marker
        drawCircle(color = Color(0xFF2E7D32), radius = 5f, center = Offset(centerX, centerY))
    }
}

@Composable
fun OptimizationPlot(modifier: Modifier = Modifier) {
    DrawerPaperGrid {
        val width = size.width
        val height = size.height

        // Parabola f(x) = x * (50 - x)
        // Peak is at x=25, Max Area = 625. Let's scale plot
        val margin = 40f
        val peakX = width / 2f
        val peakY = margin + 10f

        // Draw Parabola f(x) representing Area
        val path = Path()
        var first = true
        for (px in 0..100) {
            val ratio = px / 100f // 0 to 1
            val xVal = ratio * 50f
            val area = xVal * (50f - xVal) // 0 to 625

            // Translate to coordinate scope
            val xCoord = margin + ratio * (width - 2 * margin)
            val yCoord = height - margin - (area / 625f) * (height - margin - peakY)

            if (first) {
                path.moveTo(xCoord, yCoord)
                first = false
            } else {
                path.lineTo(xCoord, yCoord)
            }
        }
        drawPath(path = path, color = Color(0xFF4CAF50), style = Stroke(width = 3.dp.toPx()))

        // Shaded target peak point at x=25, y=625
        val targetX = margin + 0.5f * (width - 2 * margin)
        val targetY = peakY
        drawCircle(color = Color(0xFFE91E63), radius = 7f, center = Offset(targetX, targetY))

        // Draw Rectangle sketch
        val rectW = 60f
        val rectH = 30f
        val rectLeft = width - rectW - 20f
        val rectTop = 20f
        drawRect(
            color = Color(0x33009688),
            topLeft = Offset(rectLeft, rectTop),
            size = androidx.compose.ui.geometry.Size(rectW, rectH)
        )
        drawRect(
            color = Color(0xFF009688),
            topLeft = Offset(rectLeft, rectTop),
            size = androidx.compose.ui.geometry.Size(rectW, rectH),
            style = Stroke(width = 2f)
        )
    }
}

@Composable
fun PlanesPlot(modifier: Modifier = Modifier) {
    DrawerPaperGrid {
        val centerX = size.width / 2f
        val centerY = size.height / 2f

        // Draw an isometric 3D coordinate rig
        val arrowLength = 90f
        // X-Axis (diagonal down-left)
        drawLine(
            color = Color(0xFF78909C),
            start = Offset(centerX, centerY),
            end = Offset(centerX - arrowLength * 0.86f, centerY + arrowLength * 0.5f),
            strokeWidth = 2f
        )
        // Y-Axis (diagonal down-right)
        drawLine(
            color = Color(0xFF78909C),
            start = Offset(centerX, centerY),
            end = Offset(centerX + arrowLength * 0.86f, centerY + arrowLength * 0.5f),
            strokeWidth = 2f
        )
        // Z-Axis (vertical up)
        drawLine(
            color = Color(0xFF78909C),
            start = Offset(centerX, centerY),
            end = Offset(centerX, centerY - arrowLength),
            strokeWidth = 2f
        )

        // Draw illustrative intersecting grid frames
        val plane1 = Path().apply {
            moveTo(centerX - 40f, centerY - 60f)
            lineTo(centerX + 60f, centerY - 40f)
            lineTo(centerX + 20f, centerY + 30f)
            lineTo(centerX - 80f, centerY + 10f)
            close()
        }
        drawPath(path = plane1, color = Color(0x22FF9800))
        drawPath(path = plane1, color = Color(0xFFFF9800), style = Stroke(width = 1.dp.toPx()))

        val plane2 = Path().apply {
            moveTo(centerX - 60f, centerY - 30f)
            lineTo(centerX + 70f, centerY - 50f)
            lineTo(centerX + 50f, centerY + 50f)
            lineTo(centerX - 80f, centerY + 65f)
            close()
        }
        drawPath(path = plane2, color = Color(0x222196F3))
        drawPath(path = plane2, color = Color(0xFF2196F3), style = Stroke(width = 1.dp.toPx()))

        // Intersection point
        drawCircle(color = Color(0xFFD32F2F), radius = 8f, center = Offset(centerX - 10f, centerY + 2f))
    }
}

@Composable
fun IntegralPlot(modifier: Modifier = Modifier) {
    DrawerPaperGrid {
        val centerX = size.width / 4f
        val baseLineY = size.height - 40f

        // Draw axes
        drawLine(
            color = Color(0xFF90A4AE),
            start = Offset(centerX - 30f, baseLineY),
            end = Offset(size.width - 20f, baseLineY),
            strokeWidth = 2f
        )
        drawLine(
            color = Color(0xFF90A4AE),
            start = Offset(centerX, 10f),
            end = Offset(centerX, size.height - 10f),
            strokeWidth = 2f
        )

        // Plot function f(x) = x * e^(2x)
        // x goes from 0 to 1.2
        val path = Path()
        val fillPath = Path()
        var first = true

        val plotWidth = size.width - centerX - 40f
        val peakVal = 1.0f * exp(2.0f) // ~ 7.39
        val plotHeight = baseLineY - 20f

        fillPath.moveTo(centerX, baseLineY)

        for (px in 0..100) {
            val ratio = px / 100f
            val xVal = ratio * 1.2f
            val yVal = xVal * exp(2 * xVal) // f(x)

            val sx = centerX + ratio * plotWidth
            val sy = baseLineY - (yVal / peakVal) * plotHeight

            if (first) {
                path.moveTo(sx, sy)
                first = false
            } else {
                path.lineTo(sx, sy)
            }

            // Fill under curve between x=0 and x=1 (ratio up to 1/1.2 = 0.833)
            if (xVal <= 1.0f) {
                fillPath.lineTo(sx, sy)
            }
        }

        // Draw shaded area
        val xLimitCoord = centerX + (1.0f / 1.2f) * plotWidth
        fillPath.lineTo(xLimitCoord, baseLineY)
        fillPath.close()

        drawPath(path = fillPath, color = Color(0x33FFCDD2))
        drawPath(path = path, color = Color(0xFFE53935), style = Stroke(width = 3.dp.toPx()))

        // Draw a solid line indicating boundary x = 1
        drawLine(
            color = Color(0xFF757575),
            start = Offset(xLimitCoord, baseLineY),
            end = Offset(xLimitCoord, baseLineY - (1.0f * exp(2.0f) / peakVal) * plotHeight),
            strokeWidth = 1.dp.toPx(),
            pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(5f, 5f), 0f)
        )
    }
}

@Composable
fun DefaultGraphPlot(modifier: Modifier = Modifier) {
    DrawerPaperGrid {
        val centerX = size.width / 2f
        val centerY = size.height / 2f
        val arrowLength = 70f

        drawLine(color = Color.LightGray, start = Offset(centerX, centerY - arrowLength), end = Offset(centerX, centerY + arrowLength), strokeWidth = 2f)
        drawLine(color = Color.LightGray, start = Offset(centerX - arrowLength, centerY), end = Offset(centerX + arrowLength, centerY), strokeWidth = 2f)

        // Draw simple wavy curve
        val path = Path()
        var first = true
        for (i in -40..40) {
            val dx = i * 2f
            val dy = kotlin.math.sin(i * 0.15f) * 30f
            val sx = centerX + dx
            val sy = centerY - dy
            if (first) {
                path.moveTo(sx, sy)
                first = false
            } else {
                path.lineTo(sx, sy)
            }
        }
        drawPath(path = path, color = Color.Gray, style = Stroke(width = 2f))
    }
}
